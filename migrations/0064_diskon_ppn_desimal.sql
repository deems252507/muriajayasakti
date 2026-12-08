-- 0064: Diskon per baris + diskon nota + PPN (bisa nyala/mati per nota) + harga beli desimal pada Penerimaan Pemasok dan Retur Pemasok.
-- Data lama aman: diskon 0, PPN "tidak ada", harga netto = harga beli lama, total nilai = jumlah qty x harga beli lama.
-- Harga beli di MASTER barang (products.harga_beli) tidak diubah di sini.

alter table supplier_receipt_lines alter column harga_beli type numeric(18,4) using harga_beli::numeric;
alter table supplier_receipt_lines add column if not exists diskon_persen numeric(9,4) not null default 0;
alter table supplier_receipt_lines add column if not exists diskon_rp numeric(18,2) not null default 0;   -- total diskon baris (Rp)
alter table supplier_receipt_lines add column if not exists jumlah numeric(18,2) not null default 0;       -- qty x harga - diskon baris
alter table supplier_receipt_lines add column if not exists harga_netto numeric(18,6) not null default 0;  -- harga per satuan setelah diskon nota (+PPN bila ditambahkan)
update supplier_receipt_lines set jumlah = round(qty * harga_beli, 2), harga_netto = harga_beli where jumlah = 0 and harga_netto = 0;

alter table supplier_receipts add column if not exists diskon_nota_persen numeric(9,4) not null default 0;
alter table supplier_receipts add column if not exists diskon_nota_rp numeric(18,2) not null default 0;
alter table supplier_receipts add column if not exists ppn_mode text not null default 'none';
alter table supplier_receipts add column if not exists ppn_persen numeric(6,2) not null default 12;
alter table supplier_receipts add column if not exists ppn_dpp11 boolean not null default true;
alter table supplier_receipts add column if not exists ppn_rp numeric(18,2) not null default 0;
alter table supplier_receipts add column if not exists subtotal numeric(18,2) not null default 0;
alter table supplier_receipts add column if not exists total_nilai numeric(18,2) not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'supplier_receipts_ppn_mode_chk') then
    alter table supplier_receipts add constraint supplier_receipts_ppn_mode_chk check (ppn_mode in ('none', 'include', 'exclude'));
  end if;
end $$;
update supplier_receipts r set
  subtotal = coalesce((select sum(l.jumlah) from supplier_receipt_lines l where l.receipt_id = r.id), 0),
  total_nilai = coalesce((select sum(l.jumlah) from supplier_receipt_lines l where l.receipt_id = r.id), 0)
where r.total_nilai = 0;

alter table supplier_return_lines alter column harga_beli type numeric(18,6) using harga_beli::numeric;

-- Pengaturan PPN (Admin 1 yang mengubah): persen, mode bawaan, dan apakah memakai DPP nilai lain 11/12 seperti Accurate.
alter table shop_profile add column if not exists ppn_setting jsonb not null default '{"persen":12,"mode":"include","dpp11":true}'::jsonb;

-- Hitung nilai nota (satu-satunya rumus; form di layar memakai rumus yang sama di src/lib/shop/nota.ts).
create or replace function shop_hitung_nota(p_sub numeric, p_dn_persen numeric, p_dn_rp numeric, p_mode text, p_ppn_persen numeric, p_dpp11 boolean)
returns table (diskon_rp numeric, ppn_rp numeric, total numeric)
language plpgsql immutable
as $$
declare
  v_dn numeric := greatest(0, coalesce(p_dn_rp, 0));
  v_base numeric;
  v_r numeric := greatest(0, coalesce(p_ppn_persen, 0)) / 100 * case when coalesce(p_dpp11, false) then 11.0 / 12.0 else 1 end;
  v_ppn numeric := 0;
begin
  if v_dn = 0 and coalesce(p_dn_persen, 0) > 0 then v_dn := round(p_sub * p_dn_persen / 100, 2); end if;
  v_dn := least(v_dn, p_sub);
  v_base := p_sub - v_dn;
  if p_mode = 'include' then v_ppn := round(v_base * v_r / (1 + v_r), 2);
  elsif p_mode = 'exclude' then v_ppn := round(v_base * v_r, 2);
  end if;
  return query select v_dn, v_ppn, case when p_mode = 'exclude' then v_base + v_ppn else v_base end;
end;
$$;

-- Simpan semua baris sebuah penerimaan (dipakai simpan baru dan ubah): stok, harga jual master, diskon baris, lalu total nota.
create or replace function shop_receipt_simpan_baris(p_id bigint, p jsonb) returns void
language plpgsql
as $$
declare
  v_item jsonb;
  v_product products%rowtype;
  v_qty int;
  v_qty_dasar int;
  v_satuan text;
  v_harga numeric;
  v_jual bigint;
  v_gross numeric;
  v_dp numeric;
  v_dr numeric;
  v_jumlah numeric;
  v_sub numeric := 0;
  v_mode text := case when p->>'ppnMode' in ('include', 'exclude') then p->>'ppnMode' else 'none' end;
  v_ppn_pct numeric := least(100, greatest(0, coalesce(nullif(p->>'ppnPersen', '')::numeric, 12)));
  v_dpp11 boolean := coalesce((p->>'ppnDpp11')::boolean, true);
  v_dnp numeric := least(100, greatest(0, coalesce(nullif(p->>'diskonNotaPersen', '')::numeric, 0)));
  v_dnr numeric := greatest(0, coalesce(nullif(p->>'diskonNotaRp', '')::numeric, 0));
  v_h record;
begin
  for v_item in select * from jsonb_array_elements(p->'items') loop
    select * into v_product from products where id = (v_item->>'productId')::bigint for update;
    if not found then raise exception 'Barang tidak ditemukan'; end if;
    v_qty := greatest(0, floor(coalesce((v_item->>'qty')::numeric, 0)))::int;
    if v_qty <= 0 then raise exception 'Qty barang harus lebih dari 0'; end if;
    v_satuan := coalesce(nullif(v_item->>'satuan', ''), v_product.satuan);
    if v_satuan = v_product.satuan_alt and v_product.isi_satuan_alt > 0 then
      v_qty_dasar := v_qty * v_product.isi_satuan_alt;
    else
      v_qty_dasar := v_qty;
      v_satuan := v_product.satuan;
    end if;
    v_harga := round(greatest(0, coalesce(nullif(v_item->>'hargaBeli', '')::numeric, 0)), 4);
    v_jual := greatest(0, floor(coalesce(nullif(v_item->>'hargaJual', '')::numeric, 0)))::bigint;
    v_gross := round(v_qty * v_harga, 2);
    v_dp := least(100, greatest(0, coalesce(nullif(v_item->>'diskonPersen', '')::numeric, 0)));
    v_dr := greatest(0, coalesce(nullif(v_item->>'diskonRp', '')::numeric, 0));
    if v_dr = 0 and v_dp > 0 then v_dr := round(v_gross * v_dp / 100, 2); end if;
    v_dr := least(v_dr, v_gross);
    v_jumlah := v_gross - v_dr;
    v_sub := v_sub + v_jumlah;
    insert into supplier_receipt_lines (receipt_id, product_id, qty, satuan, qty_dasar, harga_beli, diskon_persen, diskon_rp, jumlah, harga_netto)
    values (p_id, v_product.id, v_qty, v_satuan, v_qty_dasar, v_harga, v_dp, v_dr, v_jumlah, 0);
    update products set stok = stok + v_qty_dasar where id = v_product.id;
    if v_jual > 0 then
      if v_satuan = v_product.satuan_alt and v_product.isi_satuan_alt > 0 then
        update products set harga_jual_alt = v_jual where id = v_product.id;
      else
        update products set harga_jual = v_jual where id = v_product.id;
      end if;
    end if;
  end loop;

  select * into v_h from shop_hitung_nota(v_sub, v_dnp, v_dnr, v_mode, v_ppn_pct, v_dpp11);
  update supplier_receipts set
    diskon_nota_persen = v_dnp, diskon_nota_rp = v_h.diskon_rp, ppn_mode = v_mode, ppn_persen = v_ppn_pct, ppn_dpp11 = v_dpp11,
    ppn_rp = v_h.ppn_rp, subtotal = v_sub, total_nilai = v_h.total
  where id = p_id;
  -- Harga netto per satuan = bagian baris itu dari total nota (sudah termasuk diskon nota dan PPN bila ditambahkan) / qty.
  if v_sub > 0 then
    update supplier_receipt_lines set harga_netto = round(jumlah * v_h.total / v_sub / qty, 6) where receipt_id = p_id;
  else
    update supplier_receipt_lines set harga_netto = 0 where receipt_id = p_id;
  end if;
end;
$$;

create or replace function shop_receive_supplier(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_invoice text := btrim(coalesce(p->>'invoiceNo', ''));
  v_supplier bigint := nullif(p->>'supplierId', '')::bigint;
  v_date timestamptz := coalesce(nullif(p->>'receivedAt', '')::timestamptz, now());
  v_notes text := coalesce(p->>'notes', '');
  v_created_by text := coalesce(p->>'createdBy', '');
  v_receipt_id bigint;
begin
  if v_invoice = '' then raise exception 'Nomor invoice barang masuk wajib diisi'; end if;
  if v_supplier is null then raise exception 'Pemasok wajib dipilih'; end if;
  if not exists (select 1 from partners where id = v_supplier and tipe = 'Supplier') then
    raise exception 'Pemasok tidak ditemukan';
  end if;
  if exists (select 1 from supplier_receipts where lower(invoice_no) = lower(v_invoice)) then
    raise exception 'Nomor invoice barang masuk sudah digunakan';
  end if;
  if jsonb_typeof(coalesce(p->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then
    raise exception 'Minimal satu barang harus dimasukkan';
  end if;

  insert into supplier_receipts (invoice_no, supplier_id, received_at, notes, created_by)
  values (v_invoice, v_supplier, v_date, v_notes, v_created_by)
  returning id into v_receipt_id;
  perform set_config('shop.receipt_id', v_receipt_id::text, true);
  perform set_config('shop.receipt_edit', 'false', true);
  perform shop_receipt_simpan_baris(v_receipt_id, p);
  perform set_config('shop.receipt_id', '', true);
  perform set_config('shop.receipt_edit', '', true);
  return jsonb_build_object('ok', true, 'id', v_receipt_id, 'invoiceNo', v_invoice);
end;
$$;

-- Inti ubah penerimaan (dipanggil pembungkus alokasi dari 0053/0054, yang tidak berubah).
create or replace function shop_update_supplier_receipt_core(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_id bigint := nullif(p->>'id', '')::bigint;
  v_invoice text := btrim(coalesce(p->>'invoiceNo', ''));
  v_supplier bigint := nullif(p->>'supplierId', '')::bigint;
  v_date timestamptz := coalesce(nullif(p->>'receivedAt', '')::timestamptz, now());
  v_notes text := coalesce(p->>'notes', '');
  v_receipt supplier_receipts%rowtype;
  v_line supplier_receipt_lines%rowtype;
  v_stok int;
  v_nama text;
begin
  if v_id is null then raise exception 'Penerimaan tidak ditemukan'; end if;
  select * into v_receipt from supplier_receipts where id = v_id for update;
  if not found then raise exception 'Penerimaan pemasok tidak ditemukan'; end if;
  if v_invoice = '' then raise exception 'Nomor invoice barang masuk wajib diisi'; end if;
  if v_supplier is null then raise exception 'Pemasok wajib dipilih'; end if;
  if not exists (select 1 from partners where id = v_supplier and tipe = 'Supplier') then
    raise exception 'Pemasok tidak ditemukan';
  end if;
  if exists (select 1 from supplier_receipts where lower(invoice_no) = lower(v_invoice) and id <> v_id) then
    raise exception 'Nomor invoice barang masuk sudah digunakan';
  end if;
  if jsonb_typeof(coalesce(p->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then
    raise exception 'Minimal satu barang harus dimasukkan';
  end if;

  for v_line in select * from supplier_receipt_lines where receipt_id = v_id for update loop
    select nama into v_nama from products where id = v_line.product_id;
    update products set stok = stok - v_line.qty_dasar where id = v_line.product_id returning stok into v_stok;
    if v_stok is null then raise exception 'Barang pada penerimaan ini tidak ditemukan'; end if;
    if v_stok < 0 then raise exception 'Stok % tidak cukup untuk mengubah penerimaan ini.', coalesce(v_nama, 'barang'); end if;
  end loop;

  delete from supplier_receipt_lines where receipt_id = v_id;
  update supplier_receipts set invoice_no = v_invoice, supplier_id = v_supplier, received_at = v_date, notes = v_notes where id = v_id;

  perform set_config('shop.receipt_id', v_id::text, true);
  perform set_config('shop.receipt_edit', 'true', true);
  perform shop_receipt_simpan_baris(v_id, p);
  perform set_config('shop.receipt_id', '', true);
  perform set_config('shop.receipt_edit', '', true);
  return jsonb_build_object('ok', true, 'id', v_id, 'invoiceNo', v_invoice);
end;
$$;

-- Retur pemasok: harga retur = harga netto baris faktur asal (setelah diskon baris, diskon nota, dan PPN bila ditambahkan), boleh desimal.
create or replace function shop_return_supplier(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_supplier bigint := nullif(p->>'supplierId', '')::bigint;
  v_date timestamptz := coalesce(nullif(p->>'returnedAt', '')::timestamptz, now());
  v_notes text := left(btrim(coalesce(p->>'notes', '')), 500);
  v_by text := coalesce(p->>'createdBy', '');
  v_actor text := coalesce(p->>'actor', '');
  v_year text;
  v_seq int;
  v_no text;
  v_id bigint;
  v_item jsonb;
  v_src supplier_receipt_lines%rowtype;
  v_rec supplier_receipts%rowtype;
  v_prod products%rowtype;
  v_raw numeric;
  v_qty int;
  v_qd int;
  v_satuan text;
  v_factor int;
  v_harga numeric;
  v_dari text;
  v_alasan text;
  v_before int;
  v_max int;
  v_sisa int;
begin
  if v_supplier is null then raise exception 'Pemasok wajib dipilih.'; end if;
  if not exists (select 1 from partners where id = v_supplier and tipe = 'Supplier') then
    raise exception 'Pemasok tidak ditemukan.';
  end if;
  if jsonb_typeof(coalesce(p->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then
    raise exception 'Minimal satu barang harus diretur.';
  end if;

  -- Nomor otomatis per tahun: RTP-2026-0001. Penghitung tidak pernah mundur, jadi nomor retur yang sudah dihapus
  -- (dan mungkin sudah tercetak) tidak dipakai lagi. Baris penghitung terkunci sampai transaksi selesai, jadi dua Admin bersamaan aman.
  v_year := to_char(v_date at time zone 'Asia/Makassar', 'YYYY');
  insert into supplier_return_counters (tahun, terakhir) values (v_year, 1)
  on conflict (tahun) do update set terakhir = supplier_return_counters.terakhir + 1
  returning terakhir into v_seq;
  v_no := 'RTP-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  insert into supplier_returns (retur_no, supplier_id, returned_at, notes, created_by)
  values (v_no, v_supplier, v_date, v_notes, v_by)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    select * into v_src from supplier_receipt_lines where id = nullif(v_item->>'receiptLineId', '')::bigint for update;
    if not found then raise exception 'Baris faktur asal tidak ditemukan. Mungkin fakturnya sudah diubah atau dihapus.'; end if;
    select * into v_rec from supplier_receipts where id = v_src.receipt_id;
    if v_rec.supplier_id <> v_supplier then
      raise exception 'Barang dari faktur % bukan milik pemasok yang dipilih.', v_rec.invoice_no;
    end if;
    select * into v_prod from products where id = v_src.product_id for update;
    if not found then raise exception 'Barang tidak ditemukan.'; end if;

    v_raw := coalesce(nullif(v_item->>'qty', '')::numeric, 0);
    if v_raw <= 0 or v_raw <> floor(v_raw) then
      raise exception 'Qty retur % harus bilangan bulat lebih dari 0.', v_prod.nama;
    end if;
    v_qty := v_raw::int;

    -- Satuan retur: satuan pada faktur (mis. Dus) atau satuan dasar barang (mis. Pcs). Harga ikut faktur asal.
    v_factor := greatest(1, v_src.qty_dasar / greatest(v_src.qty, 1));
    v_satuan := coalesce(nullif(btrim(v_item->>'satuan'), ''), v_src.satuan);
    if v_satuan = v_src.satuan then
      v_qd := v_qty * v_factor;
      v_harga := v_src.harga_netto;
    elsif v_satuan = v_prod.satuan then
      v_qd := v_qty;
      v_harga := round(v_src.harga_netto / v_factor, 6);
    else
      raise exception 'Satuan retur % tidak sesuai dengan faktur % (% atau %).', v_satuan, v_rec.invoice_no, v_src.satuan, v_prod.satuan;
    end if;

    -- Sisa yang boleh diretur = jumlah di faktur - selisih yang sudah dicatat saat penerimaan (tidak pernah masuk stok) - retur sebelumnya.
    select coalesce(sum(qty_dasar), 0)::int into v_before from supplier_return_lines where receipt_line_id = v_src.id;
    v_max := v_src.qty_dasar - v_src.selisih - v_before;
    if v_qd > v_max then
      raise exception 'Retur % melebihi sisa dari faktur %. Dibeli % %, sudah diretur % %, sisa yang boleh diretur % %.',
        v_prod.nama, v_rec.invoice_no, v_src.qty_dasar, v_prod.satuan, v_before, v_prod.satuan, greatest(v_max, 0), v_prod.satuan;
    end if;

    v_dari := case when v_item->>'dari' = 'gudang' then 'gudang' else 'toko' end;
    v_alasan := left(btrim(coalesce(v_item->>'alasan', '')), 200);

    if v_dari = 'gudang' then
      update gudang_items set stok = stok - v_qd, diubah_pada = now()
        where product_id = v_prod.id and stok >= v_qd returning stok into v_sisa;
      if not found then
        select stok into v_sisa from gudang_items where product_id = v_prod.id;
        raise exception 'Stok gudang % tidak cukup untuk diretur (sisa % di gudang).', v_prod.nama, coalesce(v_sisa, 0);
      end if;
      insert into gudang_log (product_id, tipe, jumlah, qty_input, satuan_input, catatan, oleh, oleh_nama)
      values (v_prod.id, 'KOREKSI', -v_qd, v_sisa, 'base',
              left('Retur ke pemasok ' || v_no || ' (faktur ' || v_rec.invoice_no || ')', 300), v_actor, v_by);
    else
      update products set stok = stok - v_qd where id = v_prod.id and stok >= v_qd returning stok into v_sisa;
      if not found then
        select stok into v_sisa from products where id = v_prod.id;
        raise exception 'Stok toko % tidak cukup untuk diretur (sisa % di toko). Kalau barangnya ada di gudang, pilih "Dari gudang".', v_prod.nama, coalesce(v_sisa, 0);
      end if;
    end if;

    insert into supplier_return_lines (return_id, receipt_line_id, product_id, qty, satuan, qty_dasar, harga_beli, dari, alasan)
    values (v_id, v_src.id, v_prod.id, v_qty, v_satuan, v_qd, v_harga, v_dari, v_alasan);
  end loop;

  return jsonb_build_object('ok', true, 'id', v_id, 'returNo', v_no);
end;
$$;
