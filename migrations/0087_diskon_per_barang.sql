-- Diskon persen per barang di Faktur Penjualan. harga_satuan tetap harga setelah diskon,
-- jadi total, PPN, retur, dan laporan tidak berubah cara hitungnya.
alter table invoice_lines add column if not exists harga_awal bigint;
alter table invoice_lines add column if not exists diskon_persen numeric(5, 2);

create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_mode text := p->>'ppnMode';
  v_result jsonb;
begin
  if v_mode is not null and v_mode not in ('none', 'include', 'exclude') then
    raise exception 'Pilihan PPN tidak valid';
  end if;
  v_result := shop_manual_tanpa_ppn(p);
  if v_mode is not null and not coalesce((v_result->>'duplikat')::boolean, false) then
    update invoices
    set ppn_mode = v_mode, ppn_persen = 12,
        diskon = greatest(coalesce((p->>'diskon')::bigint, 0), 0),
        jatuh_tempo = nullif(p->>'jatuhTempo', '')::date,
        ttd_penerima = left(btrim(coalesce(p->>'penerima', '')), 100),
        ttd_hormat = left(btrim(coalesce(p->>'hormat', '')), 100)
    where nomor = v_result->>'nomor' and source = 'Manual';
    -- Barang tersimpan sesuai urutan di form.
    update invoice_lines l
    set harga_awal = (b.item->>'hargaAwal')::bigint, diskon_persen = (b.item->>'diskonPersen')::numeric
    from (select id, row_number() over (order by id) as n from invoice_lines
          where invoice_id = (select id from invoices where nomor = v_result->>'nomor')) u
    join jsonb_array_elements(p->'items') with ordinality as b(item, n) on b.n = u.n
    where l.id = u.id;
    v_result := v_result || jsonb_build_object('total', shop_ppn_nota(v_result->>'nomor'));
  end if;
  return v_result;
end;
$$;

create or replace function shop_simpan_faktur(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_mode text := p->>'ppnMode';
  v_total bigint;
  v_batas bigint;
begin
  if v_mode is null or v_mode not in ('none', 'include', 'exclude') then
    raise exception 'Pilihan PPN tidak valid';
  end if;
  select * into v_inv from invoices where nomor = p->>'nomor' and source = 'Manual' for update;
  if not found then raise exception 'Nota tidak ditemukan'; end if;
  if lower(btrim(coalesce(p->>'tujuan', ''))) in ('', 'umum') then
    raise exception 'Isi nama pelanggan dulu';
  end if;
  if exists (select 1 from invoice_lines where invoice_id = v_inv.id and jenis <> 'KELUAR') then
    raise exception 'Nota yang ada barang Masuk tidak bisa jadi faktur penjualan';
  end if;

  update invoices
  set ppn_mode = v_mode, ppn_persen = 12,
      diskon = greatest(coalesce((p->>'diskon')::bigint, 0), 0),
      jatuh_tempo = nullif(p->>'jatuhTempo', '')::date,
      ttd_penerima = left(btrim(coalesce(p->>'penerima', '')), 100),
      ttd_hormat = left(btrim(coalesce(p->>'hormat', '')), 100)
  where id = v_inv.id;

  select coalesce(max(id), 0) into v_batas from invoice_lines where invoice_id = v_inv.id;
  perform shop_edit_manual(p);

  update invoice_lines l
  set harga_awal = (b.item->>'hargaAwal')::bigint, diskon_persen = (b.item->>'diskonPersen')::numeric
  from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) as b(item)
  where l.invoice_id = v_inv.id and l.id = (b.item->>'id')::bigint;
  update invoice_lines l
  set harga_awal = (b.item->>'hargaAwal')::bigint, diskon_persen = (b.item->>'diskonPersen')::numeric
  from (select id, row_number() over (order by id) as n from invoice_lines where invoice_id = v_inv.id and id > v_batas) u
  join jsonb_array_elements(coalesce(p->'add', '[]'::jsonb)) with ordinality as b(item, n) on b.n = u.n
  where l.id = u.id;

  -- Baris pajak yang pernah dihapus (faktur "Tanpa PPN") dibuat lagi.
  if v_mode <> 'none' then
    insert into tax_lines (
      line_id, nomor, tanggal, part_number, nama, kategori, merek, kode_pajak,
      status_bayar, pelanggan, jumlah, satuan, harga_satuan, dpp, persentase, nilai_pajak
    )
    select l.id, i.nomor, i.tanggal, pr.part_number, pr.nama, pr.kategori, pr.merek, pr.kode_pajak,
      case when i.status_bayar = 'Bon' then 'Bon' else 'Lunas' end, i.tujuan, l.jumlah, l.satuan, l.harga_satuan, 0, 0, 0
    from invoice_lines l
    join invoices i on i.id = l.invoice_id
    join products pr on pr.id = l.product_id
    where i.id = v_inv.id and not exists (select 1 from tax_lines x where x.line_id = l.id);
  end if;

  v_total := shop_ppn_nota(v_inv.nomor);
  update tax_lines x set pelanggan = btrim(p->>'tujuan') from invoice_lines l where x.line_id = l.id and l.invoice_id = v_inv.id;
  return jsonb_build_object('nomor', v_inv.nomor, 'total', v_total);
end;
$$;
