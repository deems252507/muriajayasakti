-- Draf kasir, transaksi manual, retur: catatan sementara, stok dan kas tidak berubah.
create table if not exists draf_transaksi (
  id bigserial primary key,
  jenis text not null,
  isi jsonb not null,
  dibuat_oleh text not null default '',
  diubah_at timestamptz not null default now()
);
