-- Catatan dari Admin 1 saat akses sebuah akun dihentikan sementara (status Nonaktif).
-- Catatan ini tampil di kotak layar penuh milik akun itu, dan di halaman login bila dia mencoba masuk.
alter table staff add column if not exists block_note text not null default '';
