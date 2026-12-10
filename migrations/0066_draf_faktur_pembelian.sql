-- Draf faktur pembelian: hanya catatan sementara. Stok tidak berubah sampai faktur disimpan.
create table if not exists draf_faktur_pembelian (
  id bigserial primary key,
  isi jsonb not null,
  dibuat_oleh text not null default '',
  diubah_at timestamptz not null default now()
);
