-- Fitur Daftar Harga (berdiri sendiri, tidak mengubah tabel lama).
create table if not exists price_list_category (
  id serial primary key,
  name text not null unique,
  markup_pct numeric(6,2) not null default 1,
  unit_pct numeric(6,2) not null default 3,
  sort integer not null default 0
);
create table if not exists price_list_item (
  id serial primary key,
  category_id integer not null references price_list_category(id),
  name text not null,
  packaging text not null default '',
  -- 0 = satuan saja, 1 = dus saja, 2 ke atas = isi per dus
  per_pack integer not null default 0,
  base_price integer not null default 0,
  markup_pct numeric(6,2),
  unit_pct numeric(6,2),
  manual_unit integer,
  manual_pack integer,
  sort integer not null default 0
);
create table if not exists price_list_access (username text primary key);
insert into price_list_category (name, sort) values ('Oli', 1) on conflict (name) do nothing;
