-- Foto pilihan Admin 1 untuk layar "Akses dihentikan". Kosong = tampilan ERROR bawaan.
alter table staff add column if not exists block_photo text not null default '';
