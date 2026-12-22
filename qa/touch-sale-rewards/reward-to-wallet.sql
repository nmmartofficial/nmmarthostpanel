-- NM Mart NMM001 only. The server, not the browser, decides the rate.
-- Reuse the existing two ledgers; a dedicated reference identifies a request.
SET LOCAL lock_timeout='3s';

CREATE UNIQUE INDEX IF NOT EXISTS nm_pos_reward_wallet_request
ON public.wallet_transactions (tenant_id,company_code,reference_number)
WHERE reference_type='pos_reward_conversion';

CREATE OR REPLACE FUNCTION public.pos_reward_wallet_summary(p_tenant_id bigint,p_company_code text,p_user_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $summary$
DECLARE reward_points integer; wallet_balance numeric;
BEGIN
  PERFORM nm_settlement.cashier(p_tenant_id,p_company_code);
  IF p_tenant_id IS DISTINCT FROM 1 OR p_company_code IS DISTINCT FROM 'NMM001'
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=p_user_id
      AND u.tenant_id=p_tenant_id AND u.company_code=p_company_code AND u.is_active IS TRUE)
  THEN RAISE EXCEPTION 'POS_REWARD_INVALID_CUSTOMER'; END IF;
  SELECT l.points INTO reward_points FROM public.customer_loyalty l
    WHERE l.tenant_id=p_tenant_id AND l.company_code=p_company_code AND l.user_id=p_user_id AND l.is_active IS TRUE;
  SELECT w.balance INTO wallet_balance FROM public.wallet_master w
    WHERE w.tenant_id=p_tenant_id AND w.company_code=p_company_code AND w.user_id=p_user_id AND w.is_active IS TRUE;
  RETURN jsonb_build_object('points',greatest(coalesce(reward_points,0),0),
    'wallet_balance',coalesce(wallet_balance,0),'rate',0.10);
END
$summary$;

CREATE OR REPLACE FUNCTION public.pos_reward_to_wallet(p_tenant_id bigint,p_company_code text,p_user_id bigint,p_points integer,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $convert$
DECLARE
  actor bigint:=nm_settlement.cashier(p_tenant_id,p_company_code);
  ref text:='r2c:'||p_request_id::text;
  reason constant text:='reward_point_conversion';
  note text:='Touch Sale reward conversion; staff '||actor::text;
  credit numeric:=p_points::numeric*0.10;
  loyalty public.customer_loyalty%ROWTYPE;
  wallet public.wallet_master%ROWTYPE;
  receipt public.wallet_transactions%ROWTYPE;
  reward_tx_id bigint;
  remaining integer;
  closing numeric;
BEGIN
  IF p_tenant_id IS DISTINCT FROM 1 OR p_company_code IS DISTINCT FROM 'NMM001'
    OR p_user_id IS NULL OR p_points IS NULL OR p_points<1 OR p_request_id IS NULL
  THEN RAISE EXCEPTION 'POS_REWARD_INVALID_REQUEST'; END IF;
  -- Serialize identical requests; each new request still locks the real rows.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text||':'||p_company_code||':'||ref,0));
  SELECT w.* INTO receipt FROM public.wallet_transactions w
    WHERE w.tenant_id=p_tenant_id AND w.company_code=p_company_code
      AND w.reference_type='pos_reward_conversion' AND w.reference_number=ref;
  IF FOUND THEN
    IF receipt.user_id IS DISTINCT FROM p_user_id OR receipt.amount IS DISTINCT FROM credit
       OR receipt.narration IS DISTINCT FROM note
      THEN RAISE EXCEPTION 'POS_REWARD_REQUEST_CONFLICT'; END IF;
    RETURN public.pos_reward_wallet_summary(p_tenant_id,p_company_code,p_user_id)
      || jsonb_build_object('reference',ref,'points_converted',p_points,'credited',credit,'replay',true);
  END IF;

  PERFORM 1 FROM public.users u WHERE u.id=p_user_id AND u.tenant_id=p_tenant_id
    AND u.company_code=p_company_code AND u.is_active IS TRUE FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_REWARD_INVALID_CUSTOMER'; END IF;

  SELECT l.* INTO loyalty FROM public.customer_loyalty l
    WHERE l.tenant_id=p_tenant_id AND l.company_code=p_company_code AND l.user_id=p_user_id AND l.is_active IS TRUE
    FOR UPDATE;
  IF NOT FOUND OR coalesce(loyalty.points,0)<p_points THEN
    RAISE EXCEPTION 'POS_REWARD_INSUFFICIENT_POINTS';
  END IF;

  INSERT INTO public.wallet_master(tenant_id,company_code,user_id,customer_id,balance,wallet_type,is_active)
    VALUES(p_tenant_id,p_company_code,p_user_id,p_user_id,0,'prepaid',true)
    ON CONFLICT (tenant_id,user_id) DO NOTHING;
  SELECT w.* INTO wallet FROM public.wallet_master w
    WHERE w.tenant_id=p_tenant_id AND w.company_code=p_company_code AND w.user_id=p_user_id
    FOR UPDATE;
  IF NOT FOUND OR wallet.is_active IS NOT TRUE OR wallet.balance IS NULL
    OR wallet.balance::text IN ('NaN','Infinity','-Infinity')
    OR wallet.balance<0 OR coalesce(wallet.wallet_type,'prepaid')<>'prepaid'
  THEN RAISE EXCEPTION 'POS_REWARD_WALLET_UNAVAILABLE'; END IF;

  UPDATE public.customer_loyalty SET points=points-p_points,
    total_redeemed=coalesce(total_redeemed,0)+p_points,updated_at=now()
    WHERE id=loyalty.id RETURNING points INTO remaining;
  INSERT INTO public.loyalty_transactions(tenant_id,company_code,loyalty_point_id,user_id,points,type,reason,points_value_inr)
    VALUES(p_tenant_id,p_company_code,loyalty.id,p_user_id,-p_points,'redeem',reason,credit)
    RETURNING id INTO reward_tx_id;
  UPDATE public.wallet_master SET balance=balance+credit,updated_at=now()
    WHERE id=wallet.id RETURNING balance INTO closing;
  INSERT INTO public.wallet_transactions(tenant_id,company_code,wallet_id,user_id,amount,type,reason,
    reference_id,reference_number,opening_balance,closing_balance,narration,status,entry_type,currency,reference_type)
    VALUES(p_tenant_id,p_company_code,wallet.id,p_user_id,credit,'credit',reason,reward_tx_id,
      ref,wallet.balance,closing,note,'success','credit','INR','pos_reward_conversion');

  RETURN jsonb_build_object('points',remaining,'wallet_balance',closing,'rate',0.10,
    'reference',ref,'points_converted',p_points,'credited',credit,'replay',false);
END
$convert$;

REVOKE ALL ON FUNCTION public.pos_reward_wallet_summary(bigint,text,bigint),public.pos_reward_to_wallet(bigint,text,bigint,integer,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_reward_wallet_summary(bigint,text,bigint),public.pos_reward_to_wallet(bigint,text,bigint,integer,uuid) TO authenticated;
