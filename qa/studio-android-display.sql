-- Keeps prior validators and the existing role-gated draft/publish RPC.
CREATE OR REPLACE FUNCTION public.valid_studio_design(d jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
 base jsonb:=public.studio_design_defaults();
 item jsonb; cards jsonb; card jsonb; shelves jsonb; ids jsonb; k text; routes text[]:='{}'; start_at text; end_at text;
 ad jsonb; v jsonb; obj jsonb; field_value jsonb; grp text; entry text; fld text; field_text text;
begin
 if d ? 'androidDisplay' then
   ad:=d->'androidDisplay';
   if jsonb_typeof(ad) is distinct from 'object' or octet_length(ad::text)>22000
     or ad-array['version','sections','cards','header','navigation'] <> '{}'::jsonb
     or jsonb_typeof(ad->'version') is distinct from 'number' or ad->>'version' is distinct from '1' then return false; end if;
   for grp,v in select key,value from jsonb_each(ad-'version') loop
     if jsonb_typeof(v) is distinct from 'object' then return false; end if;
     if grp in ('sections','cards') then
       for entry,obj in select key,value from jsonb_each(v) loop
         if jsonb_typeof(obj) is distinct from 'object' then return false; end if;
         if grp='sections' then
           if entry not in ('categories','brands','deals','bestsellers','new','budget','recommended','recent','all','subcategories')
             or obj-array['limit','columns','background','color']<>'{}'::jsonb then return false; end if;
         elsif entry not in ('product','brand','category','subcategory') or obj-array['shape','size','color','showLabel']<>'{}'::jsonb then return false;
         end if;
         for fld,field_value in select key,value from jsonb_each(obj) loop
           field_text:=field_value#>>'{}';
           if fld='limit' and (jsonb_typeof(field_value)<>'number' or field_text !~ '^(0|[1-9]|[1-4][0-9]|50)$') then return false;
           elsif fld='columns' and (jsonb_typeof(field_value)<>'number' or field_text !~ '^[0-5]$') then return false;
           elsif fld='background' and (jsonb_typeof(field_value)<>'string' or length(field_text)>1024 or
             (field_text<>'' and (field_text !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' or strpos(field_text,chr(92))>0))) then return false;
           elsif fld='color' and (jsonb_typeof(field_value)<>'string' or (field_text<>'' and field_text !~ '^#[a-fA-F0-9]{6}$')) then return false;
           elsif fld='shape' and (jsonb_typeof(field_value)<>'string' or field_text not in ('','Square','Rounded','Soft','Circle')) then return false;
           elsif fld='size' and (jsonb_typeof(field_value)<>'string' or field_text not in ('','Small','Medium','Large')) then return false;
           elsif fld='showLabel' and jsonb_typeof(field_value)<>'boolean' then return false;
           end if;
         end loop;
       end loop;
     else
       if (grp='header' and v-array['logo','color','showLabel']<>'{}'::jsonb)
         or (grp='navigation' and v-array['color','ink','showLabel']<>'{}'::jsonb) then return false; end if;
       for fld,field_value in select key,value from jsonb_each(v) loop
         field_text:=field_value#>>'{}';
         if fld='showLabel' and jsonb_typeof(field_value)<>'boolean' then return false;
         elsif fld in ('color','ink') and (jsonb_typeof(field_value)<>'string' or (field_text<>'' and field_text !~ '^#[a-fA-F0-9]{6}$')) then return false;
         elsif fld='logo' and (jsonb_typeof(field_value)<>'string' or length(field_text)>1024 or
           (field_text<>'' and (field_text !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' or strpos(field_text,chr(92))>0))) then return false;
         end if;
       end loop;
     end if;
   end loop;
   d:=d-'androidDisplay';
 end if;
 if d ? 'brandShelves' then
   shelves:=d->'brandShelves';
   if jsonb_typeof(shelves) is distinct from 'object' or not (shelves ?& array['featuredEnabled','discoverEnabled','featuredTitle','discoverTitle','allTitle','featuredColor','discoverColor','allColor','featuredImage','discoverImage','allImage','featuredIds','discoverIds']) or (select count(*) from jsonb_object_keys(shelves)) <> 13 then return false; end if;
   foreach k in array array['featuredEnabled','discoverEnabled'] loop
     if jsonb_typeof(shelves->k) is distinct from 'boolean' then return false; end if;
   end loop;
   foreach k in array array['featuredTitle','discoverTitle','allTitle'] loop
     if jsonb_typeof(shelves->k) is distinct from 'string' or length(btrim(shelves->>k)) not between 1 and 40 then return false; end if;
   end loop;
   foreach k in array array['featuredColor','discoverColor','allColor'] loop
     if jsonb_typeof(shelves->k) is distinct from 'string' or shelves->>k !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
   end loop;
   foreach k in array array['featuredImage','discoverImage','allImage'] loop
     if jsonb_typeof(shelves->k) is distinct from 'string' or length(shelves->>k)>1024 or (shelves->>k<>'' and shelves->>k !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$') then return false; end if;
   end loop;
   foreach k in array array['featuredIds','discoverIds'] loop
     ids:=shelves->k;
     if jsonb_typeof(ids) is distinct from 'array' then return false; end if;
     if jsonb_array_length(ids)>10 or exists(select from jsonb_array_elements(ids) x where jsonb_typeof(x) is distinct from 'string' or (x#>>'{}') !~ '^[1-9][0-9]{0,14}$')
       or (select count(distinct x) from jsonb_array_elements(ids) x) <> jsonb_array_length(ids) then return false; end if;
   end loop;
   d:=d-'brandShelves';
 end if;
 if d ? 'websiteCards' then
   cards:=d->'websiteCards';
   if jsonb_typeof(cards) is distinct from 'object'
      or cards-array['product','brand','category','subcategory'] <> '{}'::jsonb then return false; end if;
   for k in select jsonb_object_keys(cards) loop
     card:=cards->k;
     if jsonb_typeof(card) is distinct from 'object'
       or not (card ?& array['size','color','corner','imageFit'])
       or card-array['size','color','corner','imageFit'] <> '{}'::jsonb
       or jsonb_typeof(card->'size') is distinct from 'string' or card->>'size' not in ('Default','Small','Medium','Large')
       or jsonb_typeof(card->'color') is distinct from 'string' or (card->>'color' <> '' and card->>'color' !~ '^#[0-9a-fA-F]{6}$')
       or jsonb_typeof(card->'corner') is distinct from 'string' or card->>'corner' not in ('Default','Square','Rounded','Soft')
       or jsonb_typeof(card->'imageFit') is distinct from 'string' or card->>'imageFit' not in ('Default','Compact','Full') then return false; end if;
   end loop;
   d:=d-'websiteCards';
 end if;
 if jsonb_typeof(d)<>'object' or octet_length(d::text)>9500 or
   d-array(select jsonb_object_keys(base))<>'{}'::jsonb then return false; end if;
 for k in select jsonb_object_keys(base) loop
   if jsonb_typeof(d->k) is distinct from jsonb_typeof(base->k) then return false; end if;
 end loop;
 foreach k in array array['primary','accent','background','outline'] loop
   if d->>k !~ '^#[A-Fa-f0-9]{6}$' then return false; end if;
 end loop;
 foreach k in array array['fest','banner'] loop
   start_at:=d->>(k||'Start'); end_at:=d->>(k||'End');
   if start_at<>'' or end_at<>'' then
     if start_at !~ '^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d$' or end_at !~ '^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d$'
       or start_at::timestamp>=end_at::timestamp then return false; end if;
   end if;
 end loop;
 if jsonb_array_length(d->'nav')<>4 or jsonb_array_length(d->'slides') not between 1 and 5 then return false; end if;
 for item in select value from jsonb_array_elements(d->'nav') loop
   if jsonb_typeof(item)<>'object' or not(item ?& array['route','label','icon','visible'])
   or item-array['route','label','icon','visible']<>'{}'::jsonb
   or jsonb_typeof(item->'label')<>'string' or length(btrim(item->>'label')) not between 1 and 16
   or jsonb_typeof(item->'visible')<>'boolean' or coalesce(item->>'icon','') not in ('Home','Grid','Heart','Bag','Star','Cart','User','Tag')
   or coalesce(item->>'route','') not in ('Home','Categories','Wishlist','Cart') or item->>'route'=any(routes)
   or (item->>'route'='Home' and item->>'visible'='false') then return false; end if;
   routes:=array_append(routes,item->>'route');
 end loop;
 for item in select value from jsonb_array_elements(d->'slides') loop
   if jsonb_typeof(item)<>'object' or not(item ?& array['title','image','link']) or item-array['title','image','link']<>'{}'::jsonb
   or jsonb_typeof(item->'title')<>'string' or length(btrim(item->>'title')) not between 1 and 60
   or jsonb_typeof(item->'image')<>'string' or (item->>'image'<>'' and item->>'image' !~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$')
   or jsonb_typeof(item->'link')<>'string' or item->>'link' !~ '^(/[a-zA-Z0-9_?=&/-]*|https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?)$'
   or item->>'link' like '//%' or length(item->>'link')>300 or length(item->>'image')>1024 then return false; end if;
 end loop;
 return d->>'festival' in ('Diwali','Holi','Independence Day','Custom')
 and (d->>'logo'='' or d->>'logo' ~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$') and length(d->>'logo')<=1024
 and d->>'animation' in ('Fade','Zoom','None') and d->>'duration' in ('1','2','3','4')
 and d->>'ratio' in ('3:1','2:1','16:9') and d->>'speed' in ('3','5','8','10')
 and d->>'size' in ('36','48','60','72') and d->>'gap' in ('0','4','8','12')
 and d->>'border' in ('0','1','2','3') and d->>'columns' in ('2','3','4','5','6');
exception when data_exception then return false;
end $function$;
