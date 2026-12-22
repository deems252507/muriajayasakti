-- Harga sebelum "Pakai persen kategori", supaya bisa dikembalikan.
alter table price_list_item add column if not exists awal jsonb;
