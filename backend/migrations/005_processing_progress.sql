alter table documents add column if not exists chunks_done int not null default 0;
alter table documents add column if not exists chunks_total int;
alter table documents add column if not exists processing_stage text;
alter table documents add column if not exists cancel_requested boolean not null default false;
