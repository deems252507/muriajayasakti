-- Harga modal per pcs yang diketik sendiri (kosong = dihitung dari modal per dus).
alter table price_list_item add column if not exists base_unit integer;
