-- Hapus faktur yang diambil dari Transaksi Manual: hanya status fakturnya yang dilepas, nota dan stok tetap.
-- Kolom boleh NULL (tanpa default) supaya pemulihan nota terhapus yang lama tetap jalan.
alter table invoices add column if not exists faktur_dari_transaksi boolean;
alter table invoices add column if not exists faktur_diskon_asal bigint;

-- Faktur lama belum punya tanda: yang pernah dicatat "Simpan faktur penjualan" dianggap dari transaksi
-- (pilihan aman, karena notanya tidak ikut terhapus).
create or replace function shop_faktur_dari_transaksi(p_nomor text) returns boolean
language sql stable
as $$
  select coalesce(
    i.faktur_dari_transaksi,
    exists (select 1 from audit_log a where starts_with(a.action, 'Simpan faktur penjualan ' || i.nomor))
  )
  from invoices i where i.nomor = p_nomor and i.source = 'Manual' and i.ppn_mode is not null;
$$;

do $$
begin
  if to_regprocedure('shop_manual_tanpa_asal(jsonb)') is null then
    alter function shop_manual(jsonb) rename to shop_manual_tanpa_asal;
  end if;
  if to_regprocedure('shop_simpan_faktur_tanpa_asal(jsonb)') is null then
    alter function shop_simpan_faktur(jsonb) rename to shop_simpan_faktur_tanpa_asal;
  end if;
end;
$$;

-- "Buat Faktur": tandai sebagai faktur langsung.
create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  v_result := shop_manual_tanpa_asal(p);
  if p->>'ppnMode' is not null and not coalesce((v_result->>'duplikat')::boolean, false) then
    update invoices set faktur_dari_transaksi = false where nomor = v_result->>'nomor' and source = 'Manual';
  end if;
  return v_result;
end;
$$;

-- "Ambil dari Transaksi": nota yang belum jadi faktur ditandai, diskon asalnya disimpan.
create or replace function shop_simpan_faktur(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_result jsonb;
begin
  select * into v_inv from invoices where nomor = p->>'nomor' and source = 'Manual' for update;
  v_result := shop_simpan_faktur_tanpa_asal(p);
  if v_inv.ppn_mode is null then
    update invoices set faktur_dari_transaksi = true, faktur_diskon_asal = v_inv.diskon where id = v_inv.id;
  end if;
  return v_result;
end;
$$;

-- Lepas status faktur. Barang, jumlah, harga, dan stok nota tidak disentuh.
create or replace function shop_lepas_faktur(p_nomor text) returns void
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_line record;
  v_persen numeric;
  v_dpp bigint;
  v_pajak bigint;
begin
  select * into v_inv from invoices where nomor = p_nomor and source = 'Manual' for update;
  if not found or v_inv.ppn_mode is null then
    raise exception 'Faktur tidak ditemukan';
  end if;

  update invoices
  set ppn_mode = null, ppn_persen = null, ppn_rp = null, jatuh_tempo = null,
      ttd_penerima = '', ttd_hormat = '',
      diskon = coalesce(faktur_diskon_asal, 0),
      total = greatest(coalesce((
        select sum(harga_satuan * jumlah) from invoice_lines where invoice_id = v_inv.id and jenis = 'KELUAR'
      ), 0) - coalesce(faktur_diskon_asal, 0), 0),
      faktur_dari_transaksi = null, faktur_diskon_asal = null
  where id = v_inv.id;

  -- Laporan Pajak dikembalikan ke hitungan Transaksi Manual.
  delete from tax_lines x using invoice_lines l where x.line_id = l.id and l.invoice_id = v_inv.id;
  for v_line in
    select l.id, l.jumlah, l.satuan, l.harga_satuan, pr.part_number, pr.nama, pr.kategori, pr.merek, pr.kode_pajak
    from invoice_lines l join products pr on pr.id = l.product_id
    where l.invoice_id = v_inv.id and l.jenis = 'KELUAR'
  loop
    v_persen := pajak_persen(v_line.kategori);
    select dpp, nilai into v_dpp, v_pajak from tax_dpp(v_line.harga_satuan * v_line.jumlah, v_persen);
    insert into tax_lines (
      line_id, nomor, tanggal, part_number, nama, kategori, merek, kode_pajak,
      status_bayar, pelanggan, jumlah, satuan, harga_satuan, dpp, persentase, nilai_pajak
    ) values (
      v_line.id, v_inv.nomor, v_inv.tanggal, v_line.part_number, v_line.nama, v_line.kategori, v_line.merek, v_line.kode_pajak,
      case when v_inv.status_bayar = 'Bon' then 'Bon' else 'Lunas' end,
      coalesce(nullif(btrim(v_inv.tujuan), ''), 'Umum'),
      v_line.jumlah, v_line.satuan, v_line.harga_satuan, v_dpp, v_persen, v_pajak
    );
  end loop;
end;
$$;
