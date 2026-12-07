-- 0063: (1) Pengaman akhir stok toko tidak boleh minus, (2) permintaan pindah stok Gudang -> Toko dengan persetujuan Admin.
-- Hanya MENAMBAH trigger/tabel/fungsi baru. Fungsi lama tidak diubah.

-- 1. Stok toko tidak boleh TURUN sampai di bawah 0 lewat jalur apa pun (kasir, manual, retur, opname, impor, edit langsung).
--    Barang yang sudah terlanjur minus tetap bisa diedit (harga, nama, dll); aturan hanya menolak penurunan stok ke bawah 0.
create or replace function trg_products_stok_tidak_minus() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.stok < 0 then
      raise exception 'Stok % tidak boleh minus.', new.nama;
    end if;
  elsif new.stok < 0 and new.stok < old.stok then
    raise exception 'Stok % tidak cukup (tersedia %, diminta dikurangi menjadi %). Stok tidak boleh minus.', new.nama, old.stok, new.stok;
  end if;
  return new;
end;
$$;

drop trigger if exists products_stok_tidak_minus on products;
create trigger products_stok_tidak_minus
  before insert or update of stok on products
  for each row execute function trg_products_stok_tidak_minus();

-- 2. Permintaan pindah stok Gudang -> Toko dari staf yang diberi izin. Stok baru berubah setelah Admin menyetujui.
create table if not exists gudang_pindah_req (
  id bigserial primary key,
  product_id bigint not null references products (id) on delete cascade,
  jumlah int not null check (jumlah > 0),
  qty_input int not null default 0,
  satuan_input text not null default 'base' check (satuan_input in ('base', 'alt')),
  catatan text not null default '',
  status text not null default 'menunggu' check (status in ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
  diminta_oleh text not null,
  diminta_nama text not null default '',
  diminta_pada timestamptz not null default now(),
  diproses_oleh text not null default '',
  diproses_nama text not null default '',
  diproses_pada timestamptz,
  alasan_tolak text not null default '',
  log_id bigint
);

create index if not exists gudang_pindah_req_status_idx on gudang_pindah_req (status, diminta_pada desc);
create index if not exists gudang_pindah_req_product_idx on gudang_pindah_req (product_id, status);

-- 3. Setujui: pindahkan stok (kunci baris gudang), catat riwayat atas nama pemohon dan tandai sudah dicek Admin.
--    Jika stok gudang sudah berkurang, permintaan TIDAK diproses dan tetap menunggu (hasil ok = false).
--    p: { id, jumlah (opsional, Admin boleh mengurangi, tidak menambah), actor, actorName }
create or replace function shop_gudang_req_setujui(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_id bigint := (p->>'id')::bigint;
  v_actor text := coalesce(p->>'actor', '');
  v_name text := coalesce(p->>'actorName', '');
  v_req gudang_pindah_req%rowtype;
  v_jml int;
  v_qty int;
  v_unit text;
  v_catatan text;
  v_res jsonb;
begin
  select * into v_req from gudang_pindah_req where id = v_id for update;
  if not found then
    raise exception 'Permintaan tidak ditemukan.';
  end if;
  if v_req.status <> 'menunggu' then
    raise exception 'Permintaan ini sudah diproses.';
  end if;

  v_jml := coalesce((p->>'jumlah')::int, v_req.jumlah);
  if v_jml <= 0 or v_jml > v_req.jumlah then
    raise exception 'Jumlah persetujuan harus antara 1 dan jumlah yang diminta (%).', v_req.jumlah;
  end if;
  -- Jumlah dikurangi Admin: tampilkan dalam satuan dasar agar catatan tidak menyesatkan.
  v_unit := case when v_jml = v_req.jumlah then v_req.satuan_input else 'base' end;
  v_qty := case when v_jml = v_req.jumlah then v_req.qty_input else v_jml end;
  v_catatan := left(btrim(concat_ws(' | ', nullif(v_req.catatan, ''),
    'Diajukan ' || v_req.diminta_nama || ', disetujui Admin ' || v_name)), 300);

  v_res := shop_gudang_pindah(jsonb_build_object(
    'productId', v_req.product_id,
    'jumlah', v_jml,
    'qty', v_qty,
    'unit', v_unit,
    'catatan', v_catatan,
    'actor', v_req.diminta_oleh,
    'actorName', v_req.diminta_nama,
    'autoCek', true
  ));
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    return v_res;
  end if;

  update gudang_log
     set dicek_oleh = v_actor, dicek_nama = v_name
   where id = (v_res->>'logId')::bigint;

  update gudang_pindah_req
     set status = 'disetujui', jumlah = v_jml, diproses_oleh = v_actor, diproses_nama = v_name,
         diproses_pada = now(), log_id = (v_res->>'logId')::bigint
   where id = v_id;

  return v_res;
end;
$$;
