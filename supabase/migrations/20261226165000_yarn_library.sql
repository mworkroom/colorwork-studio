-- Each yarn has its own revision under the existing owner policy.
alter table public.colorwork_documents
  drop constraint colorwork_documents_kind_check,
  add constraint colorwork_documents_kind_check
    check (kind in ('recolor','motif','composer','recovery','knit','position','settings','colorways','yarn'));
