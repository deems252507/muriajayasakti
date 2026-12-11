-- Varian harga diatur per KATEGORI (bukan per barang satu-satu).
-- Admin 1 membuat varian (mis. "Kosongan", "+ Air Zuur") lalu mencentang kategori (mis. AKI).
-- Semua barang di kategori itu, termasuk barang baru, otomatis punya varian tersebut.
-- Admin 2 tinggal mengisi harga tiap varian di form Ubah barang (Daftar Sparepart).
-- Centang kategori dihapus = varian hilang dari Kasir/Transaksi Manual/form barang, harga yang sudah diisi tetap
-- tersimpan (muncul lagi kalau dicentang lagi). Stok tidak pernah dipisah per varian: 1 aki tetap 1 aki.

create table if not exists varian_master (
  id bigserial primary key,
  nama text not null,
  urut int not null default 0,
  dibuat timestamptz not null default now()
);
create unique index if not exists varian_master_nama_uq on varian_master (lower(nama));

-- kategori disimpan dalam bentuk lower(btrim(...)) supaya "Aki", "AKI ", "aki" dianggap sama.
create table if not exists varian_kategori (
  varian_id bigint not null references varian_master(id) on delete cascade,
  kategori text not null,
  primary key (varian_id, kategori)
);
create index if not exists varian_kategori_kat_idx on varian_kategori (kategori);

-- Harga per barang tetap di product_varian, sekarang terhubung ke master.
alter table product_varian add column if not exists varian_id bigint references varian_master(id) on delete cascade;

-- Data dari versi sebelumnya (varian per barang) dipindahkan ke master. Kategori yang sudah dipakai langsung dicentang.
insert into varian_master (nama)
select distinct on (lower(btrim(nama))) btrim(nama) from product_varian where btrim(nama) <> ''
order by lower(btrim(nama)), id
on conflict (lower(nama)) do nothing;

update product_varian v set varian_id = m.id
from varian_master m
where v.varian_id is null and lower(m.nama) = lower(btrim(v.nama));

delete from product_varian where varian_id is null;
delete from product_varian a using product_varian b
where a.product_id = b.product_id and a.varian_id = b.varian_id and a.id > b.id;
create unique index if not exists product_varian_pv_uq on product_varian (product_id, varian_id);

insert into varian_kategori (varian_id, kategori)
select distinct v.varian_id, lower(btrim(p.kategori))
from product_varian v join products p on p.id = v.product_id
where v.aktif and btrim(coalesce(p.kategori, '')) <> ''
on conflict do nothing;

-- Riwayat harga ikut mencatat harga varian (satu baris riwayat yang sama dengan harga jual biasa).
alter table product_price_history add column if not exists harga_varian jsonb;

-- Harga varian yang sudah diisi untuk satu barang, mis. {"Kosongan": 600000, "+ Air Zuur": 615000}.
create or replace function varian_snapshot(p_id bigint) returns jsonb
language sql stable
as $$
  select coalesce(jsonb_object_agg(m.nama, v.harga_jual), '{}'::jsonb)
  from product_varian v
  join varian_master m on m.id = v.varian_id
  where v.product_id = p_id and v.harga_jual is not null
$$;

-- Titik awal: riwayat terakhir tiap barang yang sudah punya harga varian.
update product_price_history h
set harga_varian = varian_snapshot(h.product_id)
where h.id in (
  select distinct on (product_id) id from product_price_history order by product_id, tanggal desc, id desc
)
and varian_snapshot(h.product_id) <> '{}'::jsonb;

-- Sama dengan versi 0065, ditambah: harga varian ikut dicatat, dan perubahan harga varian saja juga membuat baris riwayat.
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
  v_snap jsonb := varian_snapshot(new.id);
  v_last jsonb;
begin
  if v_rid is not null then
    select r.invoice_no, p.nama into v_inv, v_sup
    from supplier_receipts r join partners p on p.id = r.supplier_id
    where r.id = v_rid;
    if v_inv is null then v_rid := null; end if;
  end if;
  if tg_op = 'INSERT' then
    insert into product_price_history (product_id, harga_beli, harga_jual, harga_jual_alt, awal, harga_varian)
    values (new.id, coalesce(new.harga_beli, 0), coalesce(new.harga_jual, 0), coalesce(new.harga_jual_alt, 0), true,
            nullif(v_snap, '{}'::jsonb));
    return new;
  end if;
  select harga_varian into v_last from product_price_history
  where product_id = new.id order by tanggal desc, id desc limit 1;
  if coalesce(new.harga_beli, 0) is distinct from coalesce(old.harga_beli, 0)
     or coalesce(new.harga_jual, 0) is distinct from coalesce(old.harga_jual, 0)
     or coalesce(new.harga_jual_alt, 0) is distinct from coalesce(old.harga_jual_alt, 0)
     or coalesce(v_snap, '{}'::jsonb) is distinct from coalesce(v_last, '{}'::jsonb) then
    insert into product_price_history (product_id, harga_beli, harga_jual, harga_jual_alt, awal,
                                       receipt_id, receipt_invoice, receipt_supplier, receipt_edit, sumber, diubah_oleh,
                                       harga_varian)
    values (new.id, coalesce(new.harga_beli, 0), coalesce(new.harga_jual, 0), coalesce(new.harga_jual_alt, 0), false,
            v_rid, v_inv, v_sup, v_rid is not null and v_edit, v_sumber, v_oleh,
            nullif(v_snap, '{}'::jsonb));
  end if;
  return new;
end;
$$;
