-- Data terhapus bisa dipulihkan. Sebelum barang atau nota dihapus, salinan lengkapnya disimpan di
-- deleted_records. Admin bisa memulihkannya dari Riwayat Aktivitas (tombol "Pulihkan").

create table if not exists deleted_records (
  id bigserial primary key,
  kind text not null check (kind in ('barang', 'nota')),
  ref text not null,
  label text not null default '',
  snapshot jsonb not null,
  audit_id bigint,
  deleted_by text not null default '',
  deleted_name text not null default '',
  deleted_at timestamptz not null default now(),
  restored_at timestamptz,
  restored_by text not null default ''
);

create index if not exists deleted_records_audit_idx on deleted_records (audit_id);

-- Salinan barang: data barang + riwayat harga + stok gudang.
create or replace function shop_snapshot_product(p_id bigint) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'product', to_jsonb(p),
    'price_history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from product_price_history h where h.product_id = p.id), '[]'::jsonb),
    'gudang', (select to_jsonb(g) from gudang_items g where g.product_id = p.id)
  )
  from products p
  where p.id = p_id;
$$;

-- Salinan nota: nota + barisnya + pajak + pelunasan bon + retur terkait (beserta nota tukarnya).
create or replace function shop_snapshot_invoice(p_nomor text) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'invoice', to_jsonb(i),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from invoice_lines l where l.invoice_id = i.id), '[]'::jsonb),
    'returs', coalesce((select jsonb_agg(to_jsonb(r) order by r.tanggal) from returs r where r.parent_invoice = i.nomor), '[]'::jsonb),
    'retur_invoices', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from invoices x where x.source = 'Retur' and x.parent_invoice = i.nomor), '[]'::jsonb),
    'retur_lines', coalesce((
      select jsonb_agg(to_jsonb(l2) order by l2.id)
      from invoice_lines l2
      join invoices x2 on x2.id = l2.invoice_id
      where x2.source = 'Retur' and x2.parent_invoice = i.nomor
    ), '[]'::jsonb),
    'tax_lines', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.id)
      from tax_lines t
      where t.nomor = i.nomor
         or t.nomor in (select r2.id from returs r2 where r2.parent_invoice = i.nomor)
         or t.line_id in (select l3.id from invoice_lines l3 where l3.invoice_id = i.id)
         or t.line_id in (
           select l4.id
           from invoice_lines l4
           join invoices x4 on x4.id = l4.invoice_id
           where x4.source = 'Retur' and x4.parent_invoice = i.nomor
         )
    ), '[]'::jsonb),
    'cash_moves', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from cash_moves c where c.keterangan = 'Pelunasan Bon: ' || i.nomor), '[]'::jsonb)
  )
  from invoices i
  where i.nomor = p_nomor;
$$;

-- Pulihkan satu data terhapus. Semua langkah dalam satu transaksi: kalau ada yang gagal
-- (kode barang sudah dipakai, stok akan minus, dll.), tidak ada yang berubah.
create or replace function shop_restore_deleted(p_id bigint, p_user text) returns jsonb
language plpgsql
as $$
declare
  v deleted_records%rowtype;
  s jsonb;
  v_ret jsonb;
  v_item jsonb;
  v_line jsonb;
  v_qty int;
  v_konv int;
  v_dasar int;
  v_ids bigint[] := '{}';
  v_missing text;
begin
  select * into v from deleted_records where id = p_id for update;
  if not found then
    raise exception 'Data terhapus tidak ditemukan';
  end if;
  if v.restored_at is not null then
    raise exception 'Data ini sudah dipulihkan';
  end if;
  s := v.snapshot;

  if v.kind = 'barang' then
    if exists (
      select 1 from products
      where id = (s->'product'->>'id')::bigint or kode = s->'product'->>'kode'
    ) then
      raise exception 'Kode barang % sudah dipakai barang lain, tidak bisa dipulihkan', s->'product'->>'kode';
    end if;
    insert into products select * from jsonb_populate_record(null::products, s->'product');
    -- trigger riwayat harga otomatis menulis harga awal; ganti dengan riwayat aslinya
    delete from product_price_history where product_id = (s->'product'->>'id')::bigint;
    insert into product_price_history select * from jsonb_populate_recordset(null::product_price_history, s->'price_history');
    if jsonb_typeof(s->'gudang') = 'object' then
      insert into gudang_items select * from jsonb_populate_record(null::gudang_items, s->'gudang') on conflict do nothing;
    end if;

  elsif v.kind = 'nota' then
    if exists (select 1 from invoices where nomor = s->'invoice'->>'nomor') then
      raise exception 'Nomor nota % sudah dipakai lagi, tidak bisa dipulihkan', s->'invoice'->>'nomor';
    end if;

    select string_agg(distinct '#' || (l->>'product_id'), ', ') into v_missing
    from jsonb_array_elements(coalesce(s->'lines', '[]'::jsonb) || coalesce(s->'retur_lines', '[]'::jsonb)) l
    where nullif(l->>'product_id', '') is not null
      and not exists (select 1 from products p where p.id = (l->>'product_id')::bigint);
    if v_missing is not null then
      raise exception 'Ada barang pada nota ini yang sudah dihapus (ID barang %). Pulihkan barangnya dulu.', v_missing;
    end if;

    insert into invoices select * from jsonb_populate_record(null::invoices, s->'invoice');
    insert into invoice_lines select * from jsonb_populate_recordset(null::invoice_lines, s->'lines');
    insert into invoices select * from jsonb_populate_recordset(null::invoices, s->'retur_invoices');
    insert into invoice_lines select * from jsonb_populate_recordset(null::invoice_lines, s->'retur_lines');
    insert into returs select * from jsonb_populate_recordset(null::returs, s->'returs');
    insert into tax_lines select * from jsonb_populate_recordset(null::tax_lines, s->'tax_lines');
    insert into cash_moves select * from jsonb_populate_recordset(null::cash_moves, s->'cash_moves');

    -- Stok: kembalikan efek nota seperti sebelum dihapus (kebalikan dari shop_delete_invoice).
    for v_line in select value from jsonb_array_elements(coalesce(s->'lines', '[]'::jsonb))
    loop
      if nullif(v_line->>'product_id', '') is not null then
        v_dasar := coalesce((v_line->>'jumlah_dasar')::int, 0);
        update products
        set stok = stok + case when v_line->>'jenis' = 'KELUAR' then -v_dasar else v_dasar end
        where id = (v_line->>'product_id')::bigint;
        v_ids := v_ids || (v_line->>'product_id')::bigint;
      end if;
    end loop;

    for v_ret in select value from jsonb_array_elements(coalesce(s->'returs', '[]'::jsonb))
    loop
      for v_item in select value from jsonb_array_elements(coalesce(v_ret->'items', '[]'::jsonb))
      loop
        v_qty := coalesce((v_item->>'qty')::int, 0);
        continue when v_qty <= 0;
        select l into v_line
        from jsonb_array_elements(coalesce(s->'lines', '[]'::jsonb)) l
        where l->>'id' = v_item->>'lineId'
        limit 1;
        if v_line is null or nullif(v_line->>'product_id', '') is null then
          continue;
        end if;
        v_konv := case
          when coalesce((v_line->>'jumlah')::int, 0) = 0 then 1
          else greatest((v_line->>'jumlah_dasar')::int / (v_line->>'jumlah')::int, 1)
        end;
        update products set stok = stok + v_qty * v_konv where id = (v_line->>'product_id')::bigint;
        v_ids := v_ids || (v_line->>'product_id')::bigint;
      end loop;

      for v_item in select value from jsonb_array_elements(coalesce(v_ret->'exchange_items', '[]'::jsonb))
      loop
        v_dasar := coalesce(nullif(v_item->>'dasar', '')::int, coalesce((v_item->>'qty')::int, 0));
        if coalesce(nullif(v_item->>'productId', '')::bigint, 0) <> 0 and v_dasar > 0 then
          update products set stok = stok - v_dasar where id = (v_item->>'productId')::bigint;
          v_ids := v_ids || (v_item->>'productId')::bigint;
        end if;
      end loop;
    end loop;

    if exists (select 1 from products where id = any(v_ids) and stok < 0) then
      raise exception 'Stok barang tidak cukup untuk memulihkan nota ini (stok akan jadi minus)';
    end if;

  else
    raise exception 'Jenis data tidak dikenal';
  end if;

  update deleted_records set restored_at = now(), restored_by = p_user where id = p_id;
  return jsonb_build_object('kind', v.kind, 'ref', v.ref, 'label', v.label);
end;
$$;
