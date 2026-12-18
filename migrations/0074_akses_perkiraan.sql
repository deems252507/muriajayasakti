-- Perkiraan kapan akun normal kembali, ditulis Admin 1 saat menghentikan akses (contoh: "pukul 14.32 - 20.00" atau "2 hari ke depan").
alter table staff add column if not exists block_estimate text not null default '';
