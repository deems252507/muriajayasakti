-- 0058: Laporan "Barang Tidak Laku".
-- Menambah tanggal barang dibuat supaya barang yang baru ditambahkan tidak langsung dicap tidak laku.
-- Barang yang sudah ada sebelum migrasi ini dibiarkan KOSONG (tanggalnya memang tidak diketahui), jadi mereka tidak
-- ikut "terlindungi" sebagai barang baru. Hanya MENAMBAH kolom; tidak ada data lama yang diubah.

alter table products add column if not exists dibuat_pada timestamptz;
alter table products alter column dibuat_pada set default now();
