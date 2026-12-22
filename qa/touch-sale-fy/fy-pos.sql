-- Scope: NM Mart counter orders only. Run transactionally.
SET LOCAL lock_timeout='3s';
CREATE TABLE IF NOT EXISTS nm_settlement.fy_bill_series (
  tenant_id bigint NOT NULL, company_code text NOT NULL, fy integer NOT NULL,
  prefix text NOT NULL CHECK (prefix ~ '^[A-Z0-9]{1,12}$'),
  last_number bigint NOT NULL CHECK (last_number >= 0),
  PRIMARY KEY (tenant_id,company_code,fy),
  UNIQUE (tenant_id,company_code,prefix)
);
REVOKE ALL ON nm_settlement.fy_bill_series FROM PUBLIC,anon,authenticated;

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.assign_order_bill_number()'::regprocedure);
  block text := $branch$
                                        IF NEW.tenant_id = 1 AND NEW.company_code = 'NMM001'
                                           AND NEW.order_type = 'pos_counter' AND NEW.cashier_admin_user_id IS NOT NULL THEN
                                          DECLARE
                                            ist timestamp := timezone('Asia/Kolkata', now());
                                            fiscal integer := extract(year from ist)::int - CASE WHEN extract(month from ist) < 4 THEN 1 ELSE 0 END;
                                            series_prefix text;
                                            seq bigint;
                                          BEGIN
                                            INSERT INTO nm_settlement.fy_bill_series AS series (tenant_id,company_code,fy,prefix,last_number)
                                            VALUES (NEW.tenant_id,NEW.company_code,fiscal,
                                                    'NM' || to_char(fiscal % 100,'FM00') || to_char((fiscal+1) % 100,'FM00'),1)
                                            ON CONFLICT (tenant_id,company_code,fy)
                                            DO UPDATE SET last_number=series.last_number+1
                                            RETURNING prefix,last_number INTO series_prefix,seq;
                                            bill_number := series_prefix || '-' || lpad(seq::text,greatest(6,length(seq::text)),'0');
                                            IF length(bill_number)>30 THEN RAISE EXCEPTION 'POS_BILL_NUMBER_TOO_LONG'; END IF;
                                            NEW.order_no := bill_number;
                                            NEW.order_number := bill_number;
                                            RETURN NEW;
                                          END;
                                        END IF;
$branch$;
  anchor constant text := 'bill_number := ''NM'' || lpad(';
BEGIN
  IF md5(d)<>'0c50f8e5e6c7bd80293de91a14cefd5f' OR strpos(d,anchor)=0 OR strpos(d,'nm_settlement.fy_bill_series')>0
     OR strpos(d,'nextval(''public.order_bill_number_seq''::regclass)')=0
     OR length(d)-length(replace(d,anchor,''))<>length(anchor)
     OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgfoid='public.assign_order_bill_number()'::regprocedure AND tgtype=7 AND tgenabled IN ('O','A'))
     THEN RAISE EXCEPTION 'Unexpected order-number trigger; POS fiscal-series patch refused';
  END IF;
  IF EXISTS (SELECT FROM public.orders WHERE tenant_id=1 AND company_code='NMM001' AND (order_number ~ '^NM[0-9]{4}-[0-9]+$' OR order_no ~ '^NM[0-9]{4}-[0-9]+$'))
     THEN RAISE EXCEPTION 'Existing fiscal bill numbers need explicit reconciliation';
  END IF;
  EXECUTE replace(d,anchor,block||anchor);
END
$migration$;
