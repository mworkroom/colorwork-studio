-- Run as a privileged SQL session after enrolling the single owner.
-- Simulate the API roles, including Storage metadata checks. No file upload.
begin;
do $$ begin perform set_config('request.jwt.claims',json_build_object('sub',(select user_id from public.colorwork_access),'role','authenticated','is_anonymous',false)::text,true); end $$;
set local role authenticated;
do $$
begin
  if (select count(*) from public.colorwork_access) <> 1 then raise exception 'Owner access denied'; end if;
  insert into public.colorwork_documents(kind,id,payload) values ('settings','4e-rollback-test','{}');
  update public.colorwork_documents set revision=2 where id='4e-rollback-test';
  if not found then raise exception 'Owner update denied'; end if;
  update public.colorwork_documents set revision=2,payload='{"version":1,"data":null}'
    where owner_id=auth.uid() and kind='settings' and id='4e-rollback-test' and revision=1;
  if found then raise exception 'Stale delete accepted'; end if;
  insert into storage.objects (bucket_id,name) values ('colorwork-motifs', auth.uid()::text||'/4e-check.png');
  if not exists (select from storage.objects where bucket_id='colorwork-motifs' and name=auth.uid()::text||'/4e-check.png') then raise exception 'Owner cannot see test file'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('colorwork-motifs',gen_random_uuid()::text||'/4e-check.png');
    raise exception 'Wrong prefix accepted';
  exception when insufficient_privilege then null; end;
  if has_table_privilege('authenticated','public.colorwork_access','insert,update,delete') then raise exception 'Owner can change enrollment'; end if;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated','is_anonymous',false)::text,true); end $$;
set local role authenticated;
do $$
begin
  if exists (select from public.colorwork_access) or exists (select from public.colorwork_documents) then raise exception 'Unauthorized access'; end if;
  begin
    insert into public.colorwork_documents(kind,id,payload) values ('settings','other','{}');
    raise exception 'Unauthorized write';
  exception when insufficient_privilege then null; end;
  if exists (select from storage.objects where bucket_id='colorwork-motifs') then raise exception 'Unauthorized file read'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('colorwork-motifs',auth.uid()::text||'/4e-check.png');
    raise exception 'Unauthorized file insert';
  exception when insufficient_privilege then null; end;
  delete from public.colorwork_documents where kind='settings' and id='4e-rollback-test';
  if found then raise exception 'Unauthorized delete'; end if;
end $$;
reset role;
do $$ begin
  perform set_config('request.jwt.claims',json_build_object('sub',(select user_id from public.colorwork_access),'role','authenticated','is_anonymous',true)::text,true);
end $$;
set local role authenticated;
do $$
begin
  if exists (select from public.colorwork_access) or exists (select from public.colorwork_documents) then raise exception 'Anonymous session access'; end if;
end $$;
reset role;
set local role anon;
do $$
begin
  if has_table_privilege('anon','public.colorwork_documents','select,insert,update,delete') or has_table_privilege('anon','public.colorwork_access','select,insert,update,delete') then raise exception 'Anonymous access'; end if;
end $$;
reset role;
select count(*) as owner_write, max(revision) as owner_revision from public.colorwork_documents where id='4e-rollback-test';
rollback;
