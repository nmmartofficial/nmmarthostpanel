-- POS-only fields. The generic shop_address/mobile contain demo placeholders,
-- so do not use or change those values in the thermal receipt.
INSERT INTO public.app_config(tenant_id,company_code,key,value,value_type,group_name,description,is_active)
VALUES
(1,'NMM001','pos_receipt_address','Naya Nagar, Dhata Road, Manjhanpur, Kaushambi, Uttar Pradesh 212207','string','pos','NM Mart thermal counter receipt address',true),
(1,'NMM001','pos_receipt_phone','+91 8282827240','string','pos','NM Mart order phone on thermal receipts',true)
ON CONFLICT (tenant_id,key) DO NOTHING;
