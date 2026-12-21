-- Owner enrollment is a separate privileged operation. No account identifiers in source.
create table public.colorwork_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  singleton boolean not null default true unique check (singleton)
);
alter table public.colorwork_access enable row level security;
revoke all on public.colorwork_access from public, anon, authenticated;
grant select on public.colorwork_access to authenticated;
create policy colorwork_self on public.colorwork_access for select to authenticated
  using (enabled and user_id = (select auth.uid()) and
         ((select auth.jwt())->>'is_anonymous') is distinct from 'true');

-- Each save in 4F can address one record without transmitting the entire library.
create table public.colorwork_documents (
  owner_id uuid not null default auth.uid() references public.colorwork_access(user_id) on delete restrict,
  kind text not null check (kind in ('recolor','motif','composer','recovery','knit','position','settings')),
  id text not null check (length(id) between 1 and 256),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind, id)
);
alter table public.colorwork_documents enable row level security;
revoke all on public.colorwork_documents from public, anon, authenticated;
grant select, insert, delete, update (payload, revision, updated_at)
  on public.colorwork_documents to authenticated;
create policy colorwork_owner on public.colorwork_documents for all to authenticated
  using (owner_id in (select user_id from public.colorwork_access))
  with check (owner_id in (select user_id from public.colorwork_access));

-- Optional original motif PNGs. No changes to the shared project's other buckets.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('colorwork-motifs', 'colorwork-motifs', false, 31457280, array['image/png']);
create policy colorwork_motif_files on storage.objects for all to authenticated
  using (bucket_id = 'colorwork-motifs' and
         (storage.foldername(name))[1] in (select user_id::text from public.colorwork_access))
  with check (bucket_id = 'colorwork-motifs' and
              (storage.foldername(name))[1] in (select user_id::text from public.colorwork_access));
