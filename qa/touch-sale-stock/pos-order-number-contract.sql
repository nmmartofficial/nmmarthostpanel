-- Live AppHost schema uses orders.order_number varchar(30).
-- PostgreSQL coerces VALUES to the column type before running BEFORE INSERT
-- triggers, so a 40-character placeholder is invalid even though the trigger
-- assigns the final receipt number. Let the existing trigger assign it.
SET LOCAL lock_timeout = '3s';

DO $migration$
DECLARE
  definition text := pg_catalog.pg_get_functiondef('nm_settlement.place_pos_order_v2(jsonb)'::regprocedure);
  prior constant text := $expr$'POS-' || gen_random_uuid()::TEXT,$expr$;
BEGIN
  IF md5(definition) <> 'a6ab83a8100d7de36dc7c6d4c900708f'
     OR strpos(definition,prior)=0
     OR length(definition)-length(replace(definition,prior,''))<>length(prior) THEN
    RAISE EXCEPTION 'Unexpected POS checkout definition; refusing order-number patch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid='public.orders'::regclass
      AND tgname='orders_assign_bill_number_before_insert'
      AND tgfoid='public.assign_order_bill_number()'::regprocedure
      AND tgenabled IN ('O','A')
      AND tgtype=7
  ) THEN
    RAISE EXCEPTION 'Existing bill numbering trigger is not active';
  END IF;
  EXECUTE replace(definition, prior, 'NULL,');
END
$migration$;
