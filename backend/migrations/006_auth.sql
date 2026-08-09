-- Slice 8a: authentication and document ownership.

alter table documents add column if not exists user_id uuid;
alter table documents add column if not exists session_id text;
alter table documents add column if not exists last_active_at timestamptz not null default now();

-- Documents created before this migration have neither column set; give them
-- a synthetic session id so the "exactly one" rule below holds for existing
-- rows too, instead of leaving them un-scoped and inaccessible to everyone.
update documents
set session_id = 'legacy-' || id::text
where user_id is null and session_id is null;

alter table documents add constraint documents_owner_xor
    check ((user_id is not null) <> (session_id is not null));

create index if not exists documents_user_id_idx on documents(user_id);
create index if not exists documents_session_id_idx on documents(session_id);

alter table documents enable row level security;
alter table chunks enable row level security;

-- Defence in depth: this app's frontend only ever talks to our FastAPI
-- backend, never directly to Supabase's PostgREST API, and the backend
-- connects with a role that bypasses RLS. These policies matter only if the
-- publishable key were ever queried against PostgREST directly — in which
-- case a signed-in user could see just their own documents, and anonymous
-- (session-scoped) documents would be visible to no PostgREST caller at
-- all, since there's no way to prove session ownership at the Postgres
-- level.
create policy "owner can access own documents" on documents
    for all
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create policy "owner can access own chunks" on chunks
    for all
    using (exists (
        select 1 from documents d where d.id = chunks.document_id and d.user_id = auth.uid()
    ))
    with check (exists (
        select 1 from documents d where d.id = chunks.document_id and d.user_id = auth.uid()
    ));
