-- Keep the original owner policy, primary key and revision checks.
alter table public.colorwork_documents
  drop constraint colorwork_documents_kind_check,
  add constraint colorwork_documents_kind_check
    check (kind in ('recolor','motif','composer','recovery','knit','position','settings','colorways'));
