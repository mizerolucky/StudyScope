-- Per-actor daily usage. Signed-in callers are keyed by user_id; anonymous
-- callers are keyed by IP (not session_id — a session id is trivially
-- regenerated client-side by reloading the page, which would make it
-- useless as an abuse-resistant rate-limit key).
create table if not exists usage (
    id uuid primary key default gen_random_uuid(),
    user_id uuid,
    ip text,
    day date not null,
    query_count int not null default 0,
    summary_count int not null default 0,
    constraint usage_owner_xor check ((user_id is not null) <> (ip is not null))
);

create unique index if not exists usage_user_day_idx on usage(user_id, day) where user_id is not null;
create unique index if not exists usage_ip_day_idx on usage(ip, day) where ip is not null;

-- A single row per day, tracking total usage across every caller — the
-- backstop that keeps one bad day from exhausting the LLM provider's quota
-- regardless of how many individual users are under their own limits.
create table if not exists global_usage (
    day date primary key,
    query_count int not null default 0,
    summary_count int not null default 0
);
