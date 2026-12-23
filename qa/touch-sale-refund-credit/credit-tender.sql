-- Staged only. Requires refund-resolution.sql and the existing v2 checkout.
ALTER TABLE nm_settlement.receipts ADD COLUMN return_credit numeric(16,2) NOT NULL DEFAULT 0 CHECK (return_credit>=0);
CREATE TABLE nm_settlement.return_credit_redemptions (
  order_id bigint PRIMARY KEY REFERENCES public.orders(id),
  credit_code uuid NOT NULL REFERENCES nm_settlement.return_store_credits(code),
  amount numeric(12,2) NOT NULL CHECK (amount>0)
);
ALTER TABLE nm_settlement.return_credit_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nm_settlement.return_credit_redemptions FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION nm_settlement.redeem_return_credit(t bigint,c text,customer bigint,k uuid,saved bigint,v numeric)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
  IF customer IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.orders o WHERE o.id=saved AND o.tenant_id=t AND o.company_code=c AND o.user_id=customer
  ) THEN RAISE EXCEPTION 'POS_RETURN_CREDIT_UNAVAILABLE'; END IF;
  UPDATE nm_settlement.return_store_credits SET balance=balance-v WHERE code=k AND tenant_id=t AND company_code=c
    AND customer_id=customer AND balance>=v;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_CREDIT_UNAVAILABLE'; END IF;
  INSERT INTO nm_settlement.return_credit_redemptions(order_id,credit_code,amount) VALUES(saved,k,v);
END $$;
REVOKE ALL ON FUNCTION nm_settlement.redeem_return_credit(bigint,text,bigint,uuid,bigint,numeric) FROM PUBLIC,anon,authenticated;

-- Amend only the known settlement contract; a changed checkout baseline fails closed.
DO $patch$
DECLARE ddl text; a text; b text; n int:=0; f record;
BEGIN
 ddl:=pg_get_functiondef('public.pos_checkout_once(jsonb)'::regprocedure);
 FOR a,b IN SELECT * FROM (VALUES
  ($a$x numeric; y numeric; z numeric; gross numeric;$a$,$b$x numeric; y numeric; z numeric; rc numeric; credit_key uuid; gross numeric;$b$),
  ($a$ gross:=(p->>'received')$a$,$b$ rc:=coalesce((p#>>'{tenders,return_credit}')::numeric,0);
 IF rc>0 THEN
   IF coalesce(p->>'return_credit_code','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' OR
      nullif(h->>'user_id','') IS NULL THEN RAISE EXCEPTION 'POS_RETURN_CREDIT_UNAVAILABLE'; END IF;
   credit_key:=(p->>'return_credit_code')::uuid;
 END IF;
 gross:=(p->>'received')$b$),
  ($a$x+y+z=due$a$,$b$rc>=0 AND rc=round(rc,2) AND rc<1e12 AND x+y+z+rc=due$b$),
  ($a$(x>0)::int+(y>0)::int+(z>0)::int>1$a$,$b$(x>0)::int+(y>0)::int+(z>0)::int+(rc>0)::int>1$b$),
  ($a$WHEN y>0 THEN 'upi' WHEN z>0 THEN 'card' ELSE 'cash' END$a$,$b$WHEN y>0 THEN 'upi' WHEN z>0 THEN 'card' WHEN rc>0 THEN 'credit' ELSE 'cash' END$b$),
  ($a$ saved:=nm_settlement.place_pos_order_v2(p_payload);$a$,$b$ saved:=nm_settlement.place_pos_order_v2(p_payload);
 IF rc>0 THEN
   PERFORM nm_settlement.redeem_return_credit(t,c,(h->>'user_id')::bigint,credit_key,saved,rc);
   UPDATE nm_settlement.receipts SET return_credit=rc WHERE tenant=t::text AND company=c AND request_id=k;
 END IF;$b$)
 ) patches(a,b) LOOP
  IF (length(ddl)-length(replace(ddl,a,'')))<>length(a) THEN RAISE EXCEPTION 'Unexpected checkout baseline'; END IF;
  ddl:=replace(ddl,a,b);
 END LOOP;
 EXECUTE ddl;
 FOR f IN SELECT pg_get_functiondef(p.oid) def FROM pg_proc p
  WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('pos_cashier_shift_close','pos_cashier_shift_record_movement')
 LOOP
  a:='r.cash+r.upi+r.card=order_row.total_amount';
  IF strpos(f.def,a)=0 THEN RAISE EXCEPTION 'Unexpected cash shift baseline'; END IF;
  EXECUTE replace(f.def,a,'r.cash+r.upi+r.card+r.return_credit=order_row.total_amount');
  n:=n+1;
 END LOOP;
 IF n<>2 THEN RAISE EXCEPTION 'Missing cash shift routines'; END IF;
END $patch$;

CREATE OR REPLACE FUNCTION nm_settlement.saved_bill_tenders(r nm_settlement.receipts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT CASE WHEN r.order_id IS NOT NULL THEN jsonb_build_object('cash',r.cash,'upi',r.upi,'card',r.card,
    'cash_tendered',r.cash_tendered,'cash_change',r.cash_change,'return_credit',r.return_credit) ELSE null END
$$;
REVOKE ALL ON FUNCTION nm_settlement.saved_bill_tenders(nm_settlement.receipts) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pos_return_credit_balance(p_tenant_id bigint,p_company_code text,p_customer_id bigint,p_code uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor bigint:=nm_settlement.cashier(p_tenant_id,p_company_code); v numeric;
BEGIN
 SELECT balance INTO v FROM nm_settlement.return_store_credits WHERE code=p_code AND tenant_id=p_tenant_id
   AND company_code=p_company_code AND customer_id=p_customer_id AND balance>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'POS_RETURN_CREDIT_UNAVAILABLE'; END IF;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.pos_return_credit_balance(bigint,text,bigint,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_return_credit_balance(bigint,text,bigint,uuid) TO authenticated;

-- Don't strand spent credit through the legacy Orders cancellation path.
-- A dedicated credit reversal with audit ledger is a separate workflow.
CREATE OR REPLACE FUNCTION nm_settlement.guard_return_credit_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (NEW.payment_status IS DISTINCT FROM OLD.payment_status OR
     coalesce(NEW.order_status,NEW.status) IS DISTINCT FROM coalesce(OLD.order_status,OLD.status))
    AND (NEW.payment_status IS DISTINCT FROM 'paid' OR
       lower(coalesce(NEW.order_status,NEW.status,'')) IN ('cancelled','canceled','void','voided','returned'))
    AND EXISTS (SELECT 1 FROM nm_settlement.return_credit_redemptions WHERE order_id=OLD.id)
 THEN RAISE EXCEPTION 'Store-credit sale requires the store-credit reversal workflow; this action was not saved.'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION nm_settlement.guard_return_credit_order() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_return_credit_order BEFORE UPDATE OF payment_status,order_status,status ON public.orders
 FOR EACH ROW EXECUTE FUNCTION nm_settlement.guard_return_credit_order();
