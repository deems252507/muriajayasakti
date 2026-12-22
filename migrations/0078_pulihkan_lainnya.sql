-- Pemulihan untuk retur penjualan, retur ke pemasok, kas, arsip shift, dan mitra.
alter table deleted_records drop constraint if exists deleted_records_kind_check;
alter table deleted_records add constraint deleted_records_kind_check
  check (kind in ('barang', 'nota', 'faktur', 'retur', 'retur_pemasok', 'kas', 'shift', 'mitra'));

-- Salin lalu hapus dalam satu transaksi.
create or replace function shop_hapus_simpan(p_kind text, p_id text, p_user text, p_name text) returns jsonb
language plpgsql
as $$
declare
  s jsonb;
  r jsonb := '{}'::jsonb;
  v_ref text := p_id;
  v_ex bigint;
  v_stash bigint;
  v_ret returs%rowtype;
begin
  if p_kind = 'retur' then
    select * into v_ret from returs where id = p_id for update;
    if not found then raise exception 'Nota retur tidak ditemukan'; end if;
    if v_ret.exchange_value > 0 then
      select id into v_ex from invoices
      where source = 'Retur' and parent_invoice = v_ret.parent_invoice
        and (retur_id = v_ret.id or (retur_id = '' and total = v_ret.exchange_value
             and tanggal between v_ret.tanggal - interval '8 seconds' and v_ret.tanggal + interval '8 seconds'))
      order by case when retur_id = v_ret.id then 0 else 1 end, abs(extract(epoch from (tanggal - v_ret.tanggal)))
      limit 1;
    end if;
    s := jsonb_build_object(
      'retur', to_jsonb(v_ret),
      'invoice', (select to_jsonb(i) from invoices i where i.id = v_ex),
      'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from invoice_lines l where l.invoice_id = v_ex), '[]'::jsonb),
      'tax_lines', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from tax_lines t
        where t.nomor = p_id or t.line_id in (select id from invoice_lines where invoice_id = v_ex)), '[]'::jsonb)
    );
    perform shop_delete_retur(p_id);

  elsif p_kind = 'retur_pemasok' then
    select jsonb_build_object(
      'retur', to_jsonb(h),
      'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from supplier_return_lines l where l.return_id = h.id), '[]'::jsonb)
    ), h.retur_no into s, v_ref from supplier_returns h where h.id = p_id::bigint for update;
    if s is null then raise exception 'Retur tidak ditemukan.'; end if;
    r := shop_delete_supplier_return(jsonb_build_object('id', p_id::bigint, 'actor', p_user, 'createdBy', p_name));

  elsif p_kind = 'kas' then
    select jsonb_build_object('move', to_jsonb(c)), c.keterangan into s, v_ref from cash_moves c where c.id = p_id::bigint for update;
    if s is null then raise exception 'Transaksi kas tidak ditemukan.'; end if;
    delete from cash_moves where id = p_id::bigint;

  elsif p_kind = 'shift' then
    select jsonb_build_object(
      'shift', to_jsonb(h),
      'cash_moves', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from cash_moves c where c.shift_id = h.id), '[]'::jsonb)
    ) into s from shifts h where h.id = p_id and h.status <> 'AKTIF' for update;
    if s is null then raise exception 'Shift tidak ditemukan atau masih aktif.'; end if;
    delete from cash_moves where shift_id = p_id;
    delete from shifts where id = p_id;

  elsif p_kind = 'mitra' then
    select jsonb_build_object('partner', to_jsonb(m)), m.nama into s, v_ref from partners m where m.id = p_id::bigint for update;
    if s is null then raise exception 'Data tidak ditemukan.'; end if;
    delete from partners where id = p_id::bigint;

  else
    raise exception 'Jenis data tidak dikenal';
  end if;

  insert into deleted_records (kind, ref, label, snapshot, deleted_by, deleted_name)
  values (p_kind, v_ref, v_ref, s, p_user, p_name) returning id into v_stash;
  return r || jsonb_build_object('stashId', v_stash);
end;
$$;

create or replace function shop_pulihkan(p_id bigint, p_user text) returns jsonb
language plpgsql
as $$
declare
  v deleted_records%rowtype;
  s jsonb;
  v_item jsonb;
  v_line invoice_lines%rowtype;
  v_rl supplier_return_lines%rowtype;
  v_qty int;
  v_dasar int;
  v_sisa int;
  v_max int;
  v_before int;
  v_dpp bigint;
  v_pajak bigint;
  v_parent bigint;
  v_shift text;
  v_nama text;
begin
  select * into v from deleted_records where id = p_id for update;
  if not found then raise exception 'Data terhapus tidak ditemukan'; end if;
  if v.restored_at is not null then raise exception 'Data ini sudah dipulihkan'; end if;
  s := v.snapshot;

  if v.kind = 'retur' then
    if exists (select 1 from returs where id = s->'retur'->>'id') then raise exception 'Retur ini sudah ada'; end if;
    select id into v_parent from invoices where nomor = s->'retur'->>'parent_invoice' for update;
    if v_parent is null then raise exception 'Nota asal % sudah dihapus. Pulihkan notanya dulu.', s->'retur'->>'parent_invoice'; end if;

    for v_item in select value from jsonb_array_elements(coalesce(s->'retur'->'items', '[]'::jsonb)) loop
      v_qty := coalesce((v_item->>'qty')::int, 0);
      continue when v_qty <= 0;
      select * into v_line from invoice_lines where id = (v_item->>'lineId')::bigint and invoice_id = v_parent for update;
      if not found then raise exception 'Nota asal sudah diubah, retur tidak bisa dipulihkan'; end if;
      if v_line.returned_qty + v_qty > v_line.jumlah then raise exception 'Barang di nota asal sudah diretur lagi, tidak bisa dipulihkan'; end if;
      v_dasar := v_qty * (case when v_line.jumlah = 0 then 1 else greatest(v_line.jumlah_dasar / v_line.jumlah, 1) end);
      if v_line.product_id is not null then
        update products set stok = stok + v_dasar where id = v_line.product_id;
      end if;
      update invoice_lines set returned_qty = returned_qty + v_qty where id = v_line.id returning * into v_line;
      v_sisa := greatest(v_line.jumlah - v_line.returned_qty, 0);
      select dpp, nilai into v_dpp, v_pajak from tax_dpp(v_line.harga_satuan * v_sisa,
        pajak_persen(coalesce((select kategori from products where id = v_line.product_id), 'Lainnya')));
      update tax_lines set jumlah = v_sisa, dpp = v_dpp, nilai_pajak = v_pajak where line_id = v_line.id;
    end loop;

    for v_item in select value from jsonb_array_elements(coalesce(s->'retur'->'exchange_items', '[]'::jsonb)) loop
      v_dasar := coalesce(nullif(v_item->>'dasar', '')::int, coalesce((v_item->>'qty')::int, 0));
      if coalesce(nullif(v_item->>'productId', '')::bigint, 0) <> 0 and v_dasar > 0 then
        update products set stok = stok - v_dasar where id = (v_item->>'productId')::bigint and stok >= v_dasar;
        if not found then raise exception 'Stok barang pengganti tidak cukup atau barangnya sudah dihapus'; end if;
      end if;
    end loop;

    if jsonb_typeof(s->'invoice') = 'object' then
      if exists (select 1 from invoices where nomor = s->'invoice'->>'nomor') then raise exception 'Nomor nota tukar sudah dipakai lagi'; end if;
      insert into invoices select * from jsonb_populate_record(null::invoices, s->'invoice');
      insert into invoice_lines select * from jsonb_populate_recordset(null::invoice_lines, s->'lines');
    end if;
    insert into returs select * from jsonb_populate_record(null::returs, s->'retur');
    insert into tax_lines select * from jsonb_populate_recordset(null::tax_lines, s->'tax_lines');

  elsif v.kind = 'retur_pemasok' then
    if exists (select 1 from supplier_returns where lower(retur_no) = lower(s->'retur'->>'retur_no')) then raise exception 'Nomor retur sudah dipakai lagi'; end if;
    if not exists (select 1 from partners where id = (s->'retur'->>'supplier_id')::bigint) then raise exception 'Pemasok sudah dihapus. Pulihkan pemasoknya dulu.'; end if;
    insert into supplier_returns select * from jsonb_populate_record(null::supplier_returns, s->'retur');
    for v_rl in select * from jsonb_populate_recordset(null::supplier_return_lines, s->'lines') loop
      select l.qty_dasar - l.selisih into v_max from supplier_receipt_lines l where l.id = v_rl.receipt_line_id for update;
      if v_max is null then raise exception 'Faktur asal sudah diubah atau dihapus, retur tidak bisa dipulihkan'; end if;
      select coalesce(sum(qty_dasar), 0)::int into v_before from supplier_return_lines where receipt_line_id = v_rl.receipt_line_id;
      if v_before + v_rl.qty_dasar > v_max then raise exception 'Barang dari faktur asal sudah diretur lagi, tidak bisa dipulihkan'; end if;
      select nama into v_nama from products where id = v_rl.product_id;
      if v_rl.dari = 'gudang' then
        update gudang_items set stok = stok - v_rl.qty_dasar, diubah_pada = now()
          where product_id = v_rl.product_id and stok >= v_rl.qty_dasar returning stok into v_sisa;
        if not found then raise exception 'Stok gudang % tidak cukup untuk memulihkan retur', v_nama; end if;
        insert into gudang_log (product_id, tipe, jumlah, qty_input, satuan_input, catatan, oleh)
        values (v_rl.product_id, 'KOREKSI', -v_rl.qty_dasar, v_sisa, 'base', left('Retur ' || v.ref || ' dipulihkan', 300), p_user);
      else
        update products set stok = stok - v_rl.qty_dasar where id = v_rl.product_id and stok >= v_rl.qty_dasar;
        if not found then raise exception 'Stok toko % tidak cukup untuk memulihkan retur', v_nama; end if;
      end if;
      insert into supplier_return_lines select (v_rl).*;
    end loop;

  elsif v.kind = 'kas' then
    v_shift := s->'move'->>'shift_id';
    if coalesce(v_shift, '') <> '' and not exists (select 1 from shifts where id = v_shift) then
      raise exception 'Arsip shift transaksi ini sudah dihapus. Pulihkan shiftnya dulu.';
    end if;
    insert into cash_moves select * from jsonb_populate_record(null::cash_moves, s->'move');
    if s->'move'->>'jenis' = 'KELUAR' and exists (select 1 from shifts where id = v_shift and status = 'AKTIF')
       and shift_drawer(v_shift) < 0 then
      raise exception 'Uang di laci tidak cukup untuk memulihkan kas keluar ini';
    end if;

  elsif v.kind = 'shift' then
    if exists (select 1 from shifts where id = s->'shift'->>'id') then raise exception 'Shift ini sudah ada'; end if;
    insert into shifts select * from jsonb_populate_record(null::shifts, s->'shift');
    insert into cash_moves select * from jsonb_populate_recordset(null::cash_moves, s->'cash_moves');

  elsif v.kind = 'mitra' then
    if exists (select 1 from partners where tipe = s->'partner'->>'tipe' and lower(btrim(nama)) = lower(btrim(s->'partner'->>'nama'))) then
      raise exception '% dengan nama ini sudah dibuat lagi', s->'partner'->>'tipe';
    end if;
    insert into partners select * from jsonb_populate_record(null::partners, s->'partner');

  else
    raise exception 'Jenis data tidak bisa dipulihkan';
  end if;

  update deleted_records set restored_at = now(), restored_by = p_user where id = p_id;
  return jsonb_build_object('kind', v.kind, 'ref', v.ref, 'label', v.label);
end;
$$;
