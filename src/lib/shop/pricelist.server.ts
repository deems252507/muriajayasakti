import { getSql } from "@/lib/db";
import { priceListUser, priceListAudit } from "@/lib/shop/logic.server";
import type { PriceCategory, PriceItem } from "./pricelist-calc";
import type { PriceAction } from "./pricelist";

export async function load() {
  const me = await priceListUser();
  const db = await getSql();
  const categories = await db.query<PriceCategory>(
    `select id, name, markup_pct::float8 as "markupPct", unit_pct::float8 as "unitPct" from price_list_category order by sort, id`);
  const items = await db.query<PriceItem>(
    `select id, category_id as "categoryId", name, packaging, per_pack as "perPack", base_price as "basePrice",
       markup_pct::float8 as "markupPct", unit_pct::float8 as "unitPct", manual_unit as "manualUnit", manual_pack as "manualPack"
     from price_list_item order by sort, id`);
  const isAdmin1 = Boolean(me.canManageStaff);
  const admins = isAdmin1
    ? await db.query<{ username: string; name: string; allowed: boolean }>(
        `select s.username, s.name, a.username is not null as allowed from staff s
         left join price_list_access a on a.username = s.username
         where s.role = 'Admin' and not coalesce(s.can_manage_staff, false) order by s.name`)
    : [];
  return { categories, items, admins, isAdmin1 };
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
      i.markupPct === null ? null : persen(i.markupPct), i.unitPct === null ? null : persen(i.unitPct), uang(i.manualUnit), uang(i.manualPack)];
    if (i.id) await db.query(`update price_list_item set category_id=$1, name=$2, packaging=$3, per_pack=$4, base_price=$5, markup_pct=$6, unit_pct=$7, manual_unit=$8, manual_pack=$9 where id=$10`, [...p, i.id]);
    else await db.query(`insert into price_list_item (category_id,name,packaging,per_pack,base_price,markup_pct,unit_pct,manual_unit,manual_pack,sort)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,(select coalesce(max(sort),0)+1 from price_list_item))`, p);
    log = `Daftar Harga: simpan item ${i.name.trim()}`;
  } else if (a.type === "deleteItem") {
    const rows = await db.query<{ name: string }>(`delete from price_list_item where id=$1 returning name`, [a.id]);
    log = `Daftar Harga: hapus item ${rows[0]?.name ?? a.id}`;
  } else if (a.type === "deleteCategory") {
    const used = await db.query(`select 1 from price_list_item where category_id=$1 limit 1`, [a.id]);
    if (used.length) throw new Error("Kategori masih berisi barang. Hapus atau pindahkan barangnya dulu.");
    await db.query(`delete from price_list_category where id=$1`, [a.id]);
    log = "Daftar Harga: hapus kategori";
  } else if (a.type === "order") {
    const table = a.table === "category" ? "price_list_category" : "price_list_item";
    await db.query(`update ${table} t set sort = x.ord from unnest($1::int[]) with ordinality as x(id, ord) where t.id = x.id`, [a.ids]);
  } else if (a.type === "access") {
    if (!me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat memberi izin.");
    if (a.allowed) await db.query(`insert into price_list_access (username) values ($1) on conflict do nothing`, [a.username]);
    else await db.query(`delete from price_list_access where username=$1`, [a.username]);
    log = `Daftar Harga: ${a.allowed ? "beri" : "cabut"} izin ${a.username}`;
  }
  if (log) await priceListAudit(me, log);
  return { ok: true };
}
