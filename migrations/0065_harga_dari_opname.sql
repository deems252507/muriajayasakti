-- Riwayat harga: catat juga perubahan harga jual yang dilakukan dari Stok Opname, beserta siapa yang mengubah.
-- Kolom dibiarkan boleh kosong supaya data lama dan pemulihan dari Tempat Sampah tetap jalan.

alter table product_price_history
  add column if not exists sumber text,
  add column if not exists diubah_oleh text;

create or replace function trg_product_price_history() returns trigger
language plpgsql
as $$
declare
  v_rid bigint := nullif(current_setting('shop.receipt_id', true), '')::bigint;
  v_edit boolean := coalesce(nullif(current_setting('shop.receipt_edit', true), '')::boolean, false);
  v_sumber text := nullif(current_setting('shop.price_source', true), '');
  v_oleh text := nullif(current_setting('shop.price_actor', true), '');
  v_inv text;
  v_sup text;
begin
  if v_rid is not null then
    select r.invoice_no, p.nama into v_inv, v_sup
    from supplier_receipts r join partners p on p.id = r.supplier_id
    where r.id = v_rid;
    if v_inv is null then v_rid := null; end if;
  end if;
  if tg_op = 'INSERT' then
    insert into product_price_history (product_id, harga_beli, harga_jual, harga_jual_alt, awal)
    values (new.id, coalesce(new.harga_beli, 0), coalesce(new.harga_jual, 0), coalesce(new.harga_jual_alt, 0), true);
  elsif coalesce(new.harga_beli, 0) is distinct from coalesce(old.harga_beli, 0)
     or coalesce(new.harga_jual, 0) is distinct from coalesce(old.harga_jual, 0)
     or coalesce(new.harga_jual_alt, 0) is distinct from coalesce(old.harga_jual_alt, 0) then
    insert into product_price_history (product_id, harga_beli, harga_jual, harga_jual_alt, awal,
                                       receipt_id, receipt_invoice, receipt_supplier, receipt_edit, sumber, diubah_oleh)
    values (new.id, coalesce(new.harga_beli, 0), coalesce(new.harga_jual, 0), coalesce(new.harga_jual_alt, 0), false,
            v_rid, v_inv, v_sup, v_rid is not null and v_edit, v_sumber, v_oleh);
  end if;
  return new;
end;
$$;

-- Ubah harga jual dari Stok Opname. Ditolak bila harga sudah diubah orang lain sejak halaman dibuka.
create or replace function shop_set_harga_opname(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v products%rowtype;
  v_jual bigint := (p->>'hargaJual')::bigint;
  v_alt bigint := (p->>'hargaJualAlt')::bigint;
begin
  select * into v from products where id = (p->>'productId')::bigint for update;
  if not found then raise exception 'Barang tidak ditemukan'; end if;
  if coalesce(v.harga_jual, 0) <> (p->>'lamaJual')::bigint or coalesce(v.harga_jual_alt, 0) <> (p->>'lamaJualAlt')::bigint then
    raise exception 'Harga barang ini baru saja diubah. Muat ulang halaman, lalu coba lagi.';
  end if;
  perform set_config('shop.price_source', 'opname', true);
  perform set_config('shop.price_actor', coalesce(p->>'actorName', ''), true);
  update products set harga_jual = v_jual, harga_jual_alt = v_alt where id = v.id;
  perform set_config('shop.price_source', '', true);
  perform set_config('shop.price_actor', '', true);
  return jsonb_build_object('kode', v.kode, 'nama', v.nama);
end;
$$;
