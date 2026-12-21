-- Run ONLY after deploying the worker and creating the matching Vault secrets.
-- Use the full worker HTTPS endpoint as studio_notification_worker_url.
-- The studio_notification_worker_secret value must match the Edge Function secret.
begin;
do $$
begin
 if (select count(*) from vault.decrypted_secrets
     where name in ('studio_notification_worker_url','studio_notification_worker_secret')) <> 2 then
   raise exception 'Notification worker Vault configuration is missing';
 end if;
end
$$;
select cron.schedule('studio-notification-worker','* * * * *',$command$
 select net.http_post(
  url:=(select decrypted_secret from vault.decrypted_secrets where name='studio_notification_worker_url'),
  headers:=jsonb_build_object('Content-Type','application/json','x-studio-worker',
    (select decrypted_secret from vault.decrypted_secrets where name='studio_notification_worker_secret')),
  body:='{}'::jsonb,
  timeout_milliseconds:=120000
 );
$command$);
commit;
