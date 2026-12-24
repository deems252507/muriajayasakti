-- Gaya layar "Akses dihentikan" bila ada foto: '' = terminal hijau, 'kode' = foto penuh dengan kodingan berjalan.
alter table staff add column if not exists block_style text not null default '';
