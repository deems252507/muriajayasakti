-- 0075: Tanggal faktur (tanggal di nota pemasok), terpisah dari tanggal input barang masuk (received_at).
-- Data lama: kosong (tampil "-"), bisa diisi lewat Ubah faktur.

alter table supplier_receipts add column if not exists tanggal_faktur date;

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

  insert into supplier_receipts (invoice_no, supplier_id, received_at, notes, created_by, tanggal_faktur)
  values (v_invoice, v_supplier, v_date, v_notes, v_created_by, nullif(p->>'tanggalFaktur', '')::date)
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
  update supplier_receipts set invoice_no = v_invoice, supplier_id = v_supplier, received_at = v_date, notes = v_notes,
    tanggal_faktur = case when p ? 'tanggalFaktur' then nullif(p->>'tanggalFaktur', '')::date else tanggal_faktur end
  where id = v_id;

  perform set_config('shop.receipt_id', v_id::text, true);
  perform set_config('shop.receipt_edit', 'true', true);
  perform shop_receipt_simpan_baris(v_id, p);
  perform set_config('shop.receipt_id', '', true);
  perform set_config('shop.receipt_edit', '', true);
  return jsonb_build_object('ok', true, 'id', v_id, 'invoiceNo', v_invoice);
end;
$$;
