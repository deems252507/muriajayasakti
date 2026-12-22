-- Sambungan Daftar Harga ke Daftar Sparepart (sparepart hanya dibaca).
alter table price_list_item add column if not exists product_id bigint;
-- 'jual' = harga jual sparepart dipakai apa adanya, 'modal' = harga beli jadi modal lalu ditambah persen
alter table price_list_item add column if not exists link_mode text not null default 'jual';
-- Harga sparepart yang terakhir disetujui / ditolak.
alter table price_list_item add column if not exists seen_unit bigint;
alter table price_list_item add column if not exists seen_pack bigint;
