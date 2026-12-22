-- Barang masuk pemasok yang dihapus bisa dipulihkan dari Riwayat Aktivitas.
alter table deleted_records drop constraint if exists deleted_records_kind_check;
alter table deleted_records add constraint deleted_records_kind_check check (kind in ('barang', 'nota', 'faktur'));

-- Salin dulu, lalu hapus. Satu transaksi: kalau hapus ditolak, salinan juga batal.
create or replace function shop_delete_faktur_simpan(p_id bigint, p_user text, p_name text) returns jsonb
language plpgsql
as $$
declare
  s jsonb;
  r jsonb;
  v_stash bigint;
begin
  perform 1 from supplier_receipts where id = p_id for update;
  if not found then raise exception 'Penerimaan pemasok tidak ditemukan'; end if;

  select jsonb_build_object(
    'receipt', to_jsonb(h),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from supplier_receipt_lines l where l.receipt_id = h.id), '[]'::jsonb),
    'gudang_log', coalesce((select jsonb_agg(to_jsonb(g) order by g.id) from gudang_log g where g.receipt_id = h.id), '[]'::jsonb),
    'harga_ids', coalesce((select jsonb_agg(p.id) from product_price_history p where p.receipt_id = h.id), '[]'::jsonb)
  ) into s from supplier_receipts h where h.id = p_id;

  r := shop_delete_supplier_receipt(p_id);

  insert into deleted_records (kind, ref, label, snapshot, deleted_by, deleted_name)
  values ('faktur', s->'receipt'->>'invoice_no', s->'receipt'->>'invoice_no', s, p_user, p_name)
  returning id into v_stash;

  return r || jsonb_build_object('stashId', v_stash);
end;
$$;

-- Pulihkan faktur. Stok hanya bertambah (kebalikan dari hapus), jadi tidak bisa membuat stok minus.
create or replace function shop_restore_faktur(p_id bigint, p_user text) returns jsonb
language plpgsql
as $$
declare
  v deleted_records%rowtype;
  s jsonb;
  v_line supplier_receipt_lines%rowtype;
begin
  select * into v from deleted_records where id = p_id and kind = 'faktur' for update;
  if not found then raise exception 'Data terhapus tidak ditemukan'; end if;
  if v.restored_at is not null then raise exception 'Data ini sudah dipulihkan'; end if;
  s := v.snapshot;

  if exists (select 1 from supplier_receipts where lower(invoice_no) = lower(s->'receipt'->>'invoice_no')) then
    raise exception 'Nomor faktur % sudah diinput lagi, tidak bisa dipulihkan', s->'receipt'->>'invoice_no';
  end if;
  if not exists (select 1 from partners where id = (s->'receipt'->>'supplier_id')::bigint) then
    raise exception 'Pemasok faktur ini sudah dihapus, tidak bisa dipulihkan';
  end if;
  if exists (
    select 1 from jsonb_array_elements(s->'lines') l
    where not exists (select 1 from products p where p.id = (l->>'product_id')::bigint)
  ) then
    raise exception 'Ada barang di faktur ini yang sudah dihapus. Pulihkan barangnya dulu.';
  end if;

  insert into supplier_receipts select * from jsonb_populate_record(null::supplier_receipts, s->'receipt');
  insert into supplier_receipt_lines select * from jsonb_populate_recordset(null::supplier_receipt_lines, s->'lines');

  for v_line in select * from jsonb_populate_recordset(null::supplier_receipt_lines, s->'lines') loop
    update products set stok = stok + v_line.qty_dasar - v_line.selisih - v_line.ke_gudang
      where id = v_line.product_id;
    if v_line.ke_gudang > 0 then
      insert into gudang_items (product_id, ditambah_oleh) values (v_line.product_id, p_user)
        on conflict (product_id) do nothing;
      update gudang_items set stok = stok + v_line.ke_gudang, diubah_pada = now()
        where product_id = v_line.product_id;
    end if;
  end loop;

  insert into gudang_log select * from jsonb_populate_recordset(null::gudang_log, s->'gudang_log');
  update product_price_history set receipt_id = (s->'receipt'->>'id')::bigint
    where id in (select value::bigint from jsonb_array_elements_text(s->'harga_ids'));

  update deleted_records set restored_at = now(), restored_by = p_user where id = p_id;
  return jsonb_build_object('kind', 'faktur', 'ref', v.ref, 'label', v.label);
end;
$$;
