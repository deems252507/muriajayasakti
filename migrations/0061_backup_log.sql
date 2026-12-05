-- Catatan backup & pemulihan data (siapa, kapan, berapa data). Dipakai untuk menampilkan
-- "Backup terakhir" di Pengaturan supaya Admin tahu kapan terakhir kali data diamankan.

create table if not exists backup_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  kind text not null check (kind in ('export', 'restore')),
  username text not null default '',
  name text not null default '',
  tables int not null default 0,
  rows int not null default 0,
  bytes bigint not null default 0,
  encrypted boolean not null default false,
  note text not null default ''
);

create index if not exists backup_log_ts_idx on backup_log (ts desc);
