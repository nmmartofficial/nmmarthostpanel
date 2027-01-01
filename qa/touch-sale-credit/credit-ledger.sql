-- STAGING ONLY. Requires the installed nm_settlement.cashier(bigint,text) helper.
-- This does not enable credit checkout. Install only in an isolated test database.
BEGIN;
CREATE SCHEMA nm_credit;
REVOKE ALL ON SCHEMA nm_credit FROM public,anon,authenticated;
CREATE TABLE nm_credit.accounts (
  tenant_id bigint NOT NULL, company_code text NOT NULL, customer_id bigint NOT NULL,
  credit_limit numeric(14,2) NOT NULL CHECK(credit_limit>=0),
  outstanding numeric(14,2) NOT NULL DEFAULT 0 CHECK(outstanding>=0 AND outstanding<=credit_limit),
  PRIMARY KEY(tenant_id,company_code,customer_id)
);
CREATE TABLE nm_credit.events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id bigint NOT NULL, company_code text NOT NULL, customer_id bigint NOT NULL,
  kind text NOT NULL CHECK(kind IN ('limit_set','sale','repayment')),
  amount numeric(14,2) NOT NULL CHECK(amount>=0),
  balance_after numeric(14,2) NOT NULL CHECK(balance_after>=0),
  limit_after numeric(14,2) NOT NULL CHECK(limit_after>=balance_after),
  actor bigint NOT NULL, request_id uuid, order_id bigint,
  method text, reference text, reason text NOT NULL,
  fingerprint jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,company_code,customer_id)
    REFERENCES nm_credit.accounts(tenant_id,company_code,customer_id),
  UNIQUE(tenant_id,company_code,request_id)
);
CREATE UNIQUE INDEX credit_one_sale_per_order ON nm_credit.events(tenant_id,company_code,order_id)
  WHERE kind='sale';
ALTER TABLE nm_credit.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE nm_credit.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA nm_credit FROM public,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA nm_credit FROM public,anon,authenticated;

CREATE FUNCTION nm_credit.manager(t bigint,c text) RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(t,c);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.admin_users u WHERE u.id=a AND u.tenant_id=t
    AND u.company_code=c AND lower(u.role) IN ('admin','super_admin','manager')) THEN
    RAISE EXCEPTION 'CREDIT_NOT_AUTHORIZED' USING errcode='42501';
  END IF;
  RETURN a;
END $$;

-- All public writes are idempotent. A reused key with a different payload is rejected.
CREATE FUNCTION nm_credit.manage(t bigint,c text,customer bigint,k uuid,kind_arg text,
  value_arg numeric,method_arg text,ref_arg text,reason_arg text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_credit.manager(t,c); acct nm_credit.accounts%ROWTYPE;
  prior nm_credit.events%ROWTYPE; fp jsonb; result jsonb;
BEGIN
  IF k IS NULL OR customer IS NULL OR value_arg IS NULL OR value_arg<0 OR value_arg>=1e12
    OR value_arg<>round(value_arg,2) OR kind_arg NOT IN ('limit_set','repayment')
    OR nullif(btrim(reason_arg),'') IS NULL OR length(reason_arg)>300 THEN
    RAISE EXCEPTION 'CREDIT_INVALID_REQUEST';
  END IF;
  IF kind_arg='repayment' AND (value_arg<=0 OR method_arg NOT IN ('cash','upi','card')
    OR method_arg IS NULL OR (method_arg<>'cash' AND nullif(btrim(ref_arg),'') IS NULL)) THEN
    RAISE EXCEPTION 'CREDIT_INVALID_PAYMENT';
  END IF;
  fp:=jsonb_build_object('actor',a,'customer',customer,'kind',kind_arg,'value',value_arg,
    'method',method_arg,'reference',ref_arg,'reason',reason_arg);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(t::text||':'||c||':'||k::text,0));
  SELECT * INTO prior FROM nm_credit.events e WHERE e.tenant_id=t AND e.company_code=c AND e.request_id=k;
  IF FOUND THEN
    IF prior.fingerprint IS DISTINCT FROM fp THEN RAISE EXCEPTION 'CREDIT_REQUEST_MISMATCH'; END IF;
    RETURN jsonb_build_object('event_id',prior.id,'outstanding',prior.balance_after,'credit_limit',prior.limit_after);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=customer AND u.tenant_id=t
    AND u.company_code=c AND u.is_active IS TRUE) THEN RAISE EXCEPTION 'CREDIT_CUSTOMER_NOT_FOUND'; END IF;
  IF kind_arg='limit_set' THEN
    INSERT INTO nm_credit.accounts(tenant_id,company_code,customer_id,credit_limit)
      VALUES(t,c,customer,value_arg) ON CONFLICT DO NOTHING;
  END IF;
  SELECT * INTO acct FROM nm_credit.accounts x WHERE x.tenant_id=t AND x.company_code=c
    AND x.customer_id=customer FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CREDIT_ACCOUNT_NOT_FOUND'; END IF;
  IF kind_arg='limit_set' THEN
    IF value_arg<acct.outstanding THEN RAISE EXCEPTION 'CREDIT_LIMIT_BELOW_BALANCE'; END IF;
    acct.credit_limit:=value_arg;
  ELSE
    IF value_arg>acct.outstanding THEN RAISE EXCEPTION 'CREDIT_PAYMENT_EXCEEDS_BALANCE'; END IF;
    acct.outstanding:=acct.outstanding-value_arg;
  END IF;
  UPDATE nm_credit.accounts SET credit_limit=acct.credit_limit,outstanding=acct.outstanding
    WHERE tenant_id=t AND company_code=c AND customer_id=customer;
  INSERT INTO nm_credit.events(tenant_id,company_code,customer_id,kind,amount,balance_after,
    limit_after,actor,request_id,method,reference,reason,fingerprint)
    VALUES(t,c,customer,kind_arg,CASE WHEN kind_arg='repayment' THEN value_arg ELSE 0 END,
      acct.outstanding,acct.credit_limit,a,k,method_arg,ref_arg,reason_arg,fp)
    RETURNING jsonb_build_object('event_id',id,'outstanding',balance_after,'credit_limit',limit_after) INTO result;
  RETURN result;
END $$;

-- Called only by a future atomic credit checkout, never directly from the client.
-- The order and this posting must be created in the same database transaction.
CREATE FUNCTION nm_credit.post_sale(t bigint,c text,order_key bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a bigint:=nm_settlement.cashier(t,c); o public.orders%ROWTYPE; acct nm_credit.accounts%ROWTYPE;
BEGIN
  SELECT * INTO STRICT o FROM public.orders WHERE id=order_key AND tenant_id=t AND company_code=c FOR UPDATE;
  IF o.order_type<>'pos_counter' OR o.payment_method<>'credit' OR o.payment_status<>'credit'
    OR o.cashier_admin_user_id IS DISTINCT FROM a OR o.user_id IS NULL
    OR o.total_amount IS NULL OR o.total_amount<=0 THEN RAISE EXCEPTION 'CREDIT_INVALID_SALE'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=o.user_id AND u.tenant_id=t
    AND u.company_code=c AND u.is_active IS TRUE) THEN RAISE EXCEPTION 'CREDIT_CUSTOMER_NOT_FOUND'; END IF;
  IF EXISTS(SELECT 1 FROM nm_credit.events WHERE tenant_id=t AND company_code=c AND order_id=order_key AND kind='sale')
    THEN RETURN; END IF;
  SELECT * INTO acct FROM nm_credit.accounts WHERE tenant_id=t AND company_code=c AND customer_id=o.user_id FOR UPDATE;
  IF NOT FOUND OR acct.outstanding+o.total_amount>acct.credit_limit THEN RAISE EXCEPTION 'CREDIT_LIMIT_EXCEEDED'; END IF;
  UPDATE nm_credit.accounts SET outstanding=outstanding+o.total_amount
    WHERE tenant_id=t AND company_code=c AND customer_id=o.user_id RETURNING * INTO acct;
  INSERT INTO nm_credit.events(tenant_id,company_code,customer_id,kind,amount,balance_after,limit_after,actor,order_id,reason)
    VALUES(t,c,o.user_id,'sale',o.total_amount,acct.outstanding,acct.credit_limit,a,order_key,'Credit sale');
END $$;

CREATE FUNCTION public.pos_credit_manage(p_tenant_id bigint,p_company_code text,p_customer_id bigint,
  p_request_id uuid,p_kind text,p_amount numeric,p_method text,p_reference text,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT nm_credit.manage(p_tenant_id,p_company_code,p_customer_id,p_request_id,p_kind,
   p_amount,p_method,p_reference,p_reason)
$$;
CREATE FUNCTION public.pos_credit_accounts(p_tenant_id bigint,p_company_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_credit.manager(p_tenant_id,p_company_code);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('customer_id',a.customer_id,
    'name',u.name,'credit_limit',a.credit_limit,'outstanding',a.outstanding) ORDER BY u.name,a.customer_id),'[]'::jsonb)
    FROM nm_credit.accounts a JOIN public.users u ON u.id=a.customer_id
      AND u.tenant_id=a.tenant_id AND u.company_code=a.company_code
    WHERE a.tenant_id=p_tenant_id AND a.company_code=p_company_code);
END $$;
CREATE FUNCTION public.pos_credit_history(p_tenant_id bigint,p_company_code text,p_customer_id bigint,p_before bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM nm_credit.manager(p_tenant_id,p_company_code);
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC),'[]'::jsonb) FROM
    (SELECT id,kind,amount,balance_after,limit_after,order_id,method,reference,reason,created_at
     FROM nm_credit.events WHERE tenant_id=p_tenant_id AND company_code=p_company_code
       AND customer_id=p_customer_id AND (p_before IS NULL OR id<p_before)
     ORDER BY id DESC LIMIT 100) x);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA nm_credit FROM public,anon,authenticated;
REVOKE ALL ON FUNCTION public.pos_credit_manage(bigint,text,bigint,uuid,text,numeric,text,text,text) FROM public,anon;
REVOKE ALL ON FUNCTION public.pos_credit_accounts(bigint,text) FROM public,anon;
REVOKE ALL ON FUNCTION public.pos_credit_history(bigint,text,bigint,bigint) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.pos_credit_manage(bigint,text,bigint,uuid,text,numeric,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_credit_accounts(bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pos_credit_history(bigint,text,bigint,bigint) TO authenticated;
COMMIT;
