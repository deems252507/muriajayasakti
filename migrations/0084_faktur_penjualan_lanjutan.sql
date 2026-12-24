alter table invoices add column if not exists jatuh_tempo date;

create table if not exists faktur_retur (
  id bigserial primary key,
  nomor text not null,
  tanggal timestamptz not null default now(),
  alasan text not null default '',
  oleh text not null default '',
  nilai bigint not null default 0,
  items jsonb not null default '[]'::jsonb
);

-- Total, PPN, dan Laporan Pajak mengikuti pilihan di faktur. ppn_mode NULL = bukan faktur (tidak diubah).
create or replace function shop_ppn_nota(p_nomor text) returns bigint
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_gross bigint;
  v_base bigint;
  v_faktor numeric;
  t numeric;
  v_ppn bigint := 0;
  v_total bigint;
begin
  select * into v_inv from invoices where nomor = p_nomor and source = 'Manual' for update;
  if not found then return null; end if;
  if v_inv.ppn_mode is null then return v_inv.total; end if;
  select coalesce(sum(harga_satuan * jumlah), 0) into v_gross from invoice_lines where invoice_id = v_inv.id and jenis = 'KELUAR';
  v_base := greatest(v_gross - coalesce(v_inv.diskon, 0), 0);
  v_faktor := case when v_gross > 0 then v_base::numeric / v_gross else 0 end;
  t := coalesce(v_inv.ppn_persen, 12) * 11 / 12 / 100;
  v_total := v_base;
  if v_inv.ppn_mode = 'exclude' then
    v_ppn := round(v_base * t);
    v_total := v_base + v_ppn;
  elsif v_inv.ppn_mode = 'include' then
    v_ppn := round(v_base * t / (1 + t));
  end if;

  if v_inv.ppn_mode = 'none' then
    delete from tax_lines x using invoice_lines l where x.line_id = l.id and l.invoice_id = v_inv.id;
  else
    -- bruto = nilai baris setelah diskon (ditambah PPN bila "ditambahkan"), jadi DPP + PPN = bruto.
    update tax_lines x
    set harga_satuan = k.harga,
        persentase = round(t * 100, 2),
        nilai_pajak = round(k.harga * l.jumlah * t / (1 + t)),
        dpp = k.harga * l.jumlah - round(k.harga * l.jumlah * t / (1 + t))
    from invoice_lines l,
      lateral (select round(l.harga_satuan * v_faktor * case when v_inv.ppn_mode = 'exclude' then 1 + t else 1 end)::bigint as harga) k
    where x.line_id = l.id and l.invoice_id = v_inv.id;
  end if;
  update invoices set total = v_total, ppn_rp = v_ppn where id = v_inv.id;
  return v_total;
end;
$$;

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
        jatuh_tempo = nullif(p->>'jatuhTempo', '')::date
    where nomor = v_result->>'nomor' and source = 'Manual';
    v_result := v_result || jsonb_build_object('total', shop_ppn_nota(v_result->>'nomor'));
  end if;
  return v_result;
end;
$$;

-- Retur faktur: qty faktur dikurangi, stok kembali, total dan pajak dihitung ulang, dan dicatat.
create or replace function shop_retur_faktur(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_line record;
  v_qty int;
  v_lines jsonb := '[]'::jsonb;
  v_items jsonb := '[]'::jsonb;
  v_lama bigint;
  v_baru bigint;
  v_total bigint;
  v_id bigint;
begin
  select * into v_inv from invoices where nomor = p->>'nomor' and source = 'Manual' and ppn_mode is not null for update;
  if not found then raise exception 'Faktur tidak ditemukan'; end if;
  select coalesce(sum(harga_satuan * jumlah), 0) into v_lama from invoice_lines where invoice_id = v_inv.id and jenis = 'KELUAR';
  v_baru := v_lama;
  for v_line in
    select l.*, coalesce(nullif(l.custom_item, ''), pr.nama, 'Barang') as nama,
      (select coalesce(sum((i->>'qty')::int), 0) from jsonb_array_elements(p->'items') i where (i->>'id')::bigint = l.id) as ret
    from invoice_lines l left join products pr on pr.id = l.product_id
    where l.invoice_id = v_inv.id
  loop
    v_qty := v_line.ret;
    if v_qty = 0 then continue; end if;
    if v_qty < 0 or v_qty > v_line.jumlah then raise exception 'Jumlah retur % tidak valid', v_line.nama; end if;
    v_baru := v_baru - v_line.harga_satuan * v_qty;
    v_lines := v_lines || jsonb_build_object('id', v_line.id, 'qty', v_line.jumlah - v_qty);
    v_items := v_items || jsonb_build_object('nama', v_line.nama, 'qty', v_qty, 'satuan', v_line.satuan, 'harga', v_line.harga_satuan);
  end loop;
  if v_items = '[]'::jsonb then raise exception 'Isi jumlah barang yang diretur'; end if;
  if (select count(*) from invoice_lines where invoice_id = v_inv.id)
     = (select count(*) from jsonb_array_elements(v_lines) i where (i->>'qty')::int = 0) then
    raise exception 'Semua barang diretur: batalkan fakturnya lewat Hapus di Riwayat Transaksi';
  end if;
  update invoices set diskon = case when v_lama > 0 then round(coalesce(diskon, 0)::numeric * v_baru / v_lama) else 0 end where id = v_inv.id;
  v_total := (shop_edit_manual(jsonb_build_object('nomor', v_inv.nomor, 'tujuan', v_inv.tujuan, 'keterangan', v_inv.keterangan, 'lines', v_lines))->>'total')::bigint;
  insert into faktur_retur (nomor, alasan, oleh, nilai, items)
  values (v_inv.nomor, left(coalesce(p->>'alasan', ''), 300), coalesce(p->>'oleh', ''), v_inv.total - v_total, v_items)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'nomor', v_inv.nomor, 'nilai', v_inv.total - v_total, 'total', v_total, 'items', v_items);
end;
$$;
