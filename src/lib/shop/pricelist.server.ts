import { getSql } from "@/lib/db";
import { priceListUser, priceListAudit } from "@/lib/shop/logic.server";
import { pakaiPersen, type PriceCategory, type PriceItem } from "./pricelist-calc";
import type { PriceAction } from "./pricelist";

/** Harga sumber dari sparepart: unit = per pcs, pack = per dus (null bila tidak punya satuan besar). */
const SUMBER = `select p.id, p.nama, p.satuan,
  case when btrim(p.satuan_alt) <> '' and p.isi_satuan_alt > 1 then p.isi_satuan_alt else 0 end as isi, p.satuan_alt,
  p.harga_jual, p.harga_jual_alt, p.harga_beli from products p`;
const SUMBER_UNIT = `(case when i.link_mode = 'modal' then p.harga_beli else p.harga_jual end)`;
const SUMBER_PACK = `(case when i.link_mode = 'modal' then 0 else p.harga_jual_alt end)`;

export type Menunggu = { id: number; name: string; linkMode: string; perPack: number; oldUnit: number; oldPack: number; unit: number; pack: number };

async function menunggu(): Promise<Menunggu[]> {
  const db = await getSql();
  return db.query<Menunggu>(
    `select i.id, i.name, i.link_mode as "linkMode", i.per_pack as "perPack",
       coalesce(i.seen_unit, 0)::float8 as "oldUnit", coalesce(i.seen_pack, 0)::float8 as "oldPack",
       ${SUMBER_UNIT}::float8 as unit, ${SUMBER_PACK}::float8 as pack
     from price_list_item i join products p on p.id = i.product_id
     where ${SUMBER_UNIT} is distinct from i.seen_unit or ${SUMBER_PACK} is distinct from i.seen_pack
     order by i.sort, i.id`);
}

export async function cari(input: { q: string; kategori: string[] }) {
  await priceListUser();
  const db = await getSql();
  const kategori = await db.query<{ k: string }>(`select distinct btrim(kategori) as k from products where btrim(kategori) <> '' order by 1`);
  const rows = await db.query<{ id: number; nama: string; partNumber: string; merek: string; satuan: string; hargaJual: number; hargaBeli: number; sudah: boolean }>(
    `select p.id::int as id, p.nama, p.part_number as "partNumber", p.merek, p.satuan,
       p.harga_jual::float8 as "hargaJual", p.harga_beli::float8 as "hargaBeli",
       exists(select 1 from price_list_item i where i.product_id = p.id) as sudah
     from products p
     where ($1 = '' or strpos(lower(p.nama || ' ' || p.part_number || ' ' || p.merek), $1) > 0)
       and (cardinality($2::text[]) = 0 or lower(btrim(p.kategori)) = any($2::text[]))
     order by lower(p.nama) limit 200`, [input.q.trim().toLowerCase(), input.kategori.map((k) => k.trim().toLowerCase())]);
  return { rows, kategori: kategori.map((r) => r.k) };
}

export async function load() {
  const me = await priceListUser();
  const db = await getSql();
  const categories = await db.query<PriceCategory>(
    `select id, name, markup_pct::float8 as "markupPct", unit_pct::float8 as "unitPct" from price_list_category order by sort, id`);
  const items = await db.query<PriceItem>(
    `select i.id, i.category_id as "categoryId", i.name, i.packaging, i.per_pack as "perPack", i.base_price as "basePrice",
       i.markup_pct::float8 as "markupPct", i.unit_pct::float8 as "unitPct", i.base_unit as "baseUnit", i.manual_unit as "manualUnit", i.manual_pack as "manualPack",
       coalesce(p.harga_beli, 0)::float8 as beli, i.awal is not null as "bisaKembali",
       p.part_number as "partNumber", p.part_numbers_alt as "partNumbersAlt", p.merek, p.kode_pajak as "kodePajak"
     from price_list_item i left join products p on p.id = i.product_id order by i.sort, i.id`);
  const isAdmin1 = Boolean(me.canManageStaff);
  const admins = isAdmin1
    ? await db.query<{ username: string; name: string; allowed: boolean }>(
        `select s.username, s.name, a.username is not null as allowed from staff s
         left join price_list_access a on a.username = s.username
         where s.role = 'Admin' and not coalesce(s.can_manage_staff, false) order by s.name`)
    : [];
  return { categories, items, admins, isAdmin1, menunggu: await menunggu() };
}

const persen = (v: number) => {
  if (!Number.isFinite(v) || v < 0 || v > 1000) throw new Error("Persen harus antara 0 dan 1000.");
  return v;
};
const uang = (v: number | null) => {
  if (v === null) return null;
  if (!Number.isInteger(v) || v < 0 || v > 2_000_000_000) throw new Error("Harga tidak valid.");
  return v;
};

export async function save(a: PriceAction) {
  const me = await priceListUser();
  const db = await getSql();
  let log = "";
  if (a.type === "category") {
    const c = a.category;
    const name = c.name.trim();
    if (!name) throw new Error("Nama kategori wajib diisi.");
    const dup = await db.query(`select 1 from price_list_category where lower(name) = lower($1) and id <> $2`, [name, c.id]);
    if (dup.length) throw new Error("Nama kategori sudah ada.");
    const p = [name, persen(c.markupPct), persen(c.unitPct)];
    if (c.id) await db.query(`update price_list_category set name=$1, markup_pct=$2, unit_pct=$3 where id=$4`, [...p, c.id]);
    else await db.query(`insert into price_list_category (name, markup_pct, unit_pct, sort) values ($1,$2,$3,(select coalesce(max(sort),0)+1 from price_list_category))`, p);
    log = `Daftar Harga: simpan kategori ${name} (${c.markupPct}% / ${c.unitPct}%)`;
  } else if (a.type === "item") {
    const i = a.item;
    if (!i.name.trim()) throw new Error("Nama item wajib diisi.");
    if (!Number.isInteger(i.perPack) || i.perPack < 0 || i.perPack > 10000) throw new Error("Isi per dus tidak valid.");
    const p = [i.categoryId, i.name.trim(), i.packaging.trim(), i.perPack, uang(i.basePrice),
      i.markupPct === null ? null : persen(i.markupPct), i.unitPct === null ? null : persen(i.unitPct), uang(i.manualUnit), uang(i.manualPack), uang(i.baseUnit ?? null)];
    if (i.id) await db.query(`update price_list_item set category_id=$1, name=$2, packaging=$3, per_pack=$4, base_price=$5, markup_pct=$6, unit_pct=$7, manual_unit=$8, manual_pack=$9, base_unit=$10 where id=$11`, [...p, i.id]);
    else await db.query(`insert into price_list_item (category_id,name,packaging,per_pack,base_price,markup_pct,unit_pct,manual_unit,manual_pack,base_unit,sort)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(select coalesce(max(sort),0)+1 from price_list_item))`, p);
    log = `Daftar Harga: simpan item ${i.name.trim()}`;
  } else if (a.type === "deleteItem") {
    const rows = await db.query<{ name: string }>(`delete from price_list_item where id=$1 returning name`, [a.id]);
    log = `Daftar Harga: hapus item ${rows[0]?.name ?? a.id}`;
  } else if (a.type === "deleteItems") {
    const rows = await db.query<{ name: string }>(`delete from price_list_item where id = any($1::int[]) returning name`, [a.ids]);
    log = `Daftar Harga: hapus ${rows.length} item: ${rows.map((r) => r.name).join(", ").slice(0, 300)}`;
  } else if (a.type === "applyPct") {
    const rows = await db.query<PriceItem>(
      `select i.id, i.per_pack as "perPack", i.base_price as "basePrice", i.base_unit as "baseUnit", coalesce(p.harga_beli, 0)::float8 as beli
       from price_list_item i left join products p on p.id = i.product_id where i.id = any($1::int[])`, [a.ids]);
    let n = 0;
    for (const row of rows) {
      const next = pakaiPersen(row);
      if (!next) continue;
      const beli = Number(row.beli) > 0 ? Math.round(Number(row.beli)) : null;
      // awal hanya diisi sekali, jadi "harga awal" tetap yang sebelum persen pertama.
      await db.query(
        `update price_list_item set
           awal = coalesce(awal, jsonb_build_object('base_price', base_price, 'base_unit', base_unit, 'markup_pct', markup_pct, 'unit_pct', unit_pct,
             'manual_unit', manual_unit, 'manual_pack', manual_pack, 'link_mode', link_mode, 'seen_unit', seen_unit, 'seen_pack', seen_pack)),
           base_price = $1, base_unit = $2, markup_pct = null, unit_pct = null, manual_unit = null, manual_pack = null,
           link_mode = case when $3::bigint is null then link_mode else 'modal' end,
           seen_unit = coalesce($3::bigint, seen_unit),
           seen_pack = case when $3::bigint is null then seen_pack else 0 end
         where id = $4`, [uang(next.basePrice), uang(next.baseUnit ?? null), beli, row.id]);
      n++;
    }
    log = `Daftar Harga: pakai persen kategori pada ${n} barang`;
  } else if (a.type === "restorePct") {
    const rows = await db.query(
      `update price_list_item set
         base_price = (awal->>'base_price')::int, base_unit = (awal->>'base_unit')::int,
         markup_pct = (awal->>'markup_pct')::numeric, unit_pct = (awal->>'unit_pct')::numeric,
         manual_unit = (awal->>'manual_unit')::int, manual_pack = (awal->>'manual_pack')::int,
         link_mode = awal->>'link_mode', seen_unit = (awal->>'seen_unit')::bigint, seen_pack = (awal->>'seen_pack')::bigint,
         awal = null
       where id = any($1::int[]) and awal is not null returning id`, [a.ids]);
    log = `Daftar Harga: kembalikan harga awal ${rows.length} barang`;
  } else if (a.type === "deleteCategory") {
    const used = await db.query(`select 1 from price_list_item where category_id=$1 limit 1`, [a.id]);
    if (used.length) throw new Error("Kategori masih berisi barang. Hapus atau pindahkan barangnya dulu.");
    await db.query(`delete from price_list_category where id=$1`, [a.id]);
    log = "Daftar Harga: hapus kategori";
  } else if (a.type === "order") {
    const table = a.table === "category" ? "price_list_category" : "price_list_item";
    await db.query(`update ${table} t set sort = x.ord from unnest($1::int[]) with ordinality as x(id, ord) where t.id = x.id`, [a.ids]);
  } else if (a.type === "import") {
    const modal = a.mode === "modal";
    let n = 0;
    for (const id of a.productIds) {
      const [p] = await db.query<{ nama: string; satuan: string; satuan_alt: string; isi: number; harga_jual: number; harga_jual_alt: number; harga_beli: number }>(`${SUMBER} where p.id = $1`, [id]);
      if (!p) continue;
      const isi = Number(p.isi);
      const unit = Number(modal ? p.harga_beli : p.harga_jual);
      const pack = modal ? 0 : Number(p.harga_jual_alt);
      const rows = await db.query(
        `insert into price_list_item (category_id, name, packaging, per_pack, base_price, manual_unit, manual_pack, product_id, link_mode, seen_unit, seen_pack, sort)
         select $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11,(select coalesce(max(sort),0)+1 from price_list_item)
         where not exists (select 1 from price_list_item where product_id = $8::bigint) returning id`,
        [a.categoryId, p.nama, isi > 1 ? `${isi}X ${p.satuan}` : p.satuan, isi, uang(modal ? unit * Math.max(isi, 1) : 0),
          modal ? null : uang(unit || null), modal || !isi ? null : uang(pack || null), id, a.mode, unit, pack]);
      n += rows.length;
    }
    log = `Daftar Harga: ambil ${n} barang dari Daftar Sparepart`;
  } else if (a.type === "decide") {
    if (!me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat menyetujui perubahan harga.");
    const daftar = await menunggu();
    for (const lihat of a.rows) {
      const now = daftar.find((m) => m.id === lihat.id);
      if (!now) continue;
      if (now.unit !== lihat.unit || now.pack !== lihat.pack) throw new Error("Harga sparepart berubah lagi. Periksa angka terbaru, lalu setujui ulang.");
      if (a.approve && now.linkMode === "modal" && now.unit > 0) {
        await db.query(`update price_list_item set base_price=$1, base_unit=null, manual_unit=null, manual_pack=null where id=$2`, [uang(now.unit * Math.max(now.perPack, 1)), now.id]);
      } else if (a.approve && now.linkMode === "jual") {
        await db.query(`update price_list_item set manual_unit=coalesce($1::int, manual_unit), manual_pack=coalesce($2::int, manual_pack) where id=$3`, [uang(now.unit || null), now.perPack ? uang(now.pack || null) : null, now.id]);
      }
      await db.query(`update price_list_item set seen_unit=$1, seen_pack=$2 where id=$3`, [now.unit, now.pack, now.id]);
      await priceListAudit(me, `Daftar Harga: ${a.approve ? "setujui" : "tolak"} harga ${now.name} (${now.oldUnit} -> ${now.unit})`);
    }
  } else if (a.type === "access") {
    if (!me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat memberi izin.");
    if (a.allowed) await db.query(`insert into price_list_access (username) values ($1) on conflict do nothing`, [a.username]);
    else await db.query(`delete from price_list_access where username=$1`, [a.username]);
    log = `Daftar Harga: ${a.allowed ? "beri" : "cabut"} izin ${a.username}`;
  }
  if (log) await priceListAudit(me, log);
  return { ok: true };
}
