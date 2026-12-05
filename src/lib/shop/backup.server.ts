/**
 * Backup & pemulihan seluruh data aplikasi.
 *
 * Tabel TIDAK ditulis satu per satu: semua tabel di schema public ditemukan otomatis dari database,
 * jadi tabel baru dari migrasi berikutnya ikut terbackup tanpa perlu mengubah kode ini.
 *
 * Export dan import dikerjakan per potongan kecil (halaman data) karena fungsi server di Vercel punya
 * batas ukuran respons/request (~4,5 MB) dan batas waktu. Penyusunan file, kompresi, dan enkripsi
 * dilakukan di browser (lihat backup-client.ts).
 *
 * Pemulihan TIDAK PERNAH menghapus data. Dua mode:
 *  - "gabung": hanya menambah baris yang belum ada (yang sudah ada dibiarkan).
 *  - "timpa" : baris yang sama (kunci utama sama) dikembalikan ke isi backup, baris baru ikut masuk.
 * Mengembalikan database persis ke satu titik waktu (termasuk menghapus data setelahnya) adalah tugas
 * fitur restore Neon / pg_dump, bukan tombol di aplikasi, supaya salah klik tidak bisa menghapus data.
 */
import { getSql } from "@/lib/db";
import { requireBackupAdmin } from "@/lib/shop/logic.server";

/** Data sementara yang tidak berguna untuk dipulihkan (login aktif, indikator mengetik, token push per perangkat). */
const SKIP = new Set(["sessions", "_migrations", "mjs_chat_typing", "mjs_push_subscriptions"]);
const isChat = (name: string) => name.startsWith("chat_") || name.startsWith("mjs_chat_");
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

const PAGE_BYTES = 700_000;
const MAX_PAGE_ROWS = 1000;

async function sql() {
  return getSql();
}

export async function listTables(includeChat: boolean): Promise<string[]> {
  const db = await sql();
  const rows = await db.query<{ name: string }>(
    `select c.relname as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`,
  );
  return rows.map((r) => r.name).filter((n) => !SKIP.has(n) && (includeChat || !isChat(n)));
}

async function pkColumns(table: string): Promise<string[]> {
  const db = await sql();
  const rows = await db.query<{ col: string }>(
    `select a.attname as col
       from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = $1::regclass and i.indisprimary
      order by array_position(i.indkey::int2[], a.attnum)`,
    [q(table)],
  );
  return rows.map((r) => r.col);
}

async function tableColumns(table: string): Promise<Array<{ name: string; generated: boolean }>> {
  const db = await sql();
  const rows = await db.query<{ name: string; is_generated: string }>(
    `select column_name as name, is_generated
       from information_schema.columns
      where table_schema = 'public' and table_name = $1
      order by ordinal_position`,
    [table],
  );
  return rows.map((r) => ({ name: r.name, generated: r.is_generated === "ALWAYS" }));
}

/** Urutan tabel: tabel induk lebih dulu daripada tabel yang merujuknya (foreign key). */
async function fkOrder(names: string[]): Promise<string[]> {
  const db = await sql();
  const edges = await db.query<{ child: string; parent: string }>(
    `select cl.relname as child, pr.relname as parent
       from pg_constraint k
       join pg_class cl on cl.oid = k.conrelid
       join pg_class pr on pr.oid = k.confrelid
       join pg_namespace n on n.oid = cl.relnamespace
      where k.contype = 'f' and n.nspname = 'public' and cl.oid <> pr.oid`,
  );
  return topoSort(names, edges);
}

export function topoSort(names: string[], edges: Array<{ child: string; parent: string }>): string[] {
  const set = new Set(names);
  const deps = new Map<string, Set<string>>(names.map((n) => [n, new Set<string>()]));
  for (const e of edges) if (set.has(e.child) && set.has(e.parent)) deps.get(e.child)!.add(e.parent);
  const out: string[] = [];
  const left = new Set(names);
  while (left.size) {
    const ready = [...left].filter((n) => [...deps.get(n)!].every((p) => !left.has(p))).sort();
    if (!ready.length) { out.push(...[...left].sort()); break; } // siklus: sisanya tetap dicoba
    for (const n of ready) { out.push(n); left.delete(n); }
  }
  return out;
}

export async function backupManifest(data: { includeChat: boolean }) {
  await requireBackupAdmin();
  const db = await sql();
  const names = await fkOrder(await listTables(data.includeChat));
  const tables = await Promise.all(
    names.map(async (name) => {
      const r = await db.query<{ n: number; avg: number }>(
        `select count(*)::int as n, coalesce(avg(pg_column_size(t.*)), 0)::int as avg from ${q(name)} t`,
      );
      const n = Number(r[0]?.n ?? 0);
      const avg = Number(r[0]?.avg ?? 0);
      const pageSize = Math.max(1, Math.min(MAX_PAGE_ROWS, Math.floor(PAGE_BYTES / (avg * 2 + 100))));
      return { name, count: n, pageSize };
    }),
  );
  let migrations: string[] = [];
  try {
    migrations = (await db.query<{ name: string }>(`select name from _migrations order by name`)).map((r) => r.name);
  } catch { /* _migrations belum ada: abaikan */ }
  return { tables, migrations, serverTime: new Date().toISOString() };
}

export async function backupReadPage(data: { table: string; offset: number; limit: number }) {
  await requireBackupAdmin();
  const known = await listTables(true);
  if (!known.includes(data.table)) throw new Error(`Tabel tidak dikenal: ${data.table}`);
  const pk = await pkColumns(data.table);
  const order = pk.length ? pk.map(q).join(", ") : "ctid";
  const limit = Math.max(1, Math.min(MAX_PAGE_ROWS, Math.floor(data.limit) || 1));
  const offset = Math.max(0, Math.floor(data.offset) || 0);
  const db = await sql();
  const rows = await db.query<{ r: unknown }>(
    `select to_jsonb(t) as r from (select * from ${q(data.table)} order by ${order} limit $1 offset $2) t`,
    [limit, offset],
  );
  return { rows: rows.map((x) => (typeof x.r === "string" ? JSON.parse(x.r) : x.r)) as Record<string, unknown>[] };
}

export async function restorePlan(data: { tables: string[] }) {
  await requireBackupAdmin();
  const db = await sql();
  const known = await listTables(true);
  const wanted = [...new Set(data.tables)];
  const unknown = wanted.filter((t) => !known.includes(t));
  const order = await fkOrder(wanted.filter((t) => known.includes(t)));
  let migrations: string[] = [];
  try {
    migrations = (await db.query<{ name: string }>(`select name from _migrations order by name`)).map((r) => r.name);
  } catch { /* abaikan */ }
  return { order, unknown, migrations };
}

type RestoreResult = { applied: number; skipped: number; errors: string[]; note?: string };

export async function restoreChunk(data: { table: string; mode: "gabung" | "timpa"; rows: Record<string, unknown>[] }): Promise<RestoreResult> {
  await requireBackupAdmin();
  const known = await listTables(true);
  if (!known.includes(data.table)) throw new Error(`Tabel tidak dikenal: ${data.table}`);
  const rows = Array.isArray(data.rows) ? data.rows : [];
  if (!rows.length) return { applied: 0, skipped: 0, errors: [] };

  const db = await sql();
  const cols = (await tableColumns(data.table)).filter((c) => !c.generated).map((c) => c.name);
  const used = cols.filter((c) => rows.some((r) => r && Object.prototype.hasOwnProperty.call(r, c)));
  if (!used.length) return { applied: 0, skipped: rows.length, errors: [], note: "kolom tidak cocok" };

  const pk = await pkColumns(data.table);
  const T = q(data.table);
  const list = used.map(q).join(", ");

  // Tabel tanpa kunci utama tidak bisa dicocokkan baris per baris: hanya diisi kalau masih kosong.
  if (!pk.length) {
    const has = await db.query<{ e: boolean }>(`select exists(select 1 from ${T}) as e`);
    if (has[0]?.e) return { applied: 0, skipped: rows.length, errors: [], note: "tabel tanpa kunci utama sudah berisi data, dilewati" };
  }

  const pkUsable = pk.length > 0 && pk.every((c) => used.includes(c));
  const setCols = used.filter((c) => !pk.includes(c));
  let conflict = "on conflict do nothing";
  if (data.mode === "timpa" && pkUsable && setCols.length) {
    conflict = `on conflict (${pk.map(q).join(", ")}) do update set ${setCols.map((c) => `${q(c)} = excluded.${q(c)}`).join(", ")}`;
  }
  const stmt = `insert into ${T} (${list}) overriding system value
                select ${list} from jsonb_populate_recordset(null::${T}, $1::jsonb)
                ${conflict} returning 1 as ok`;

  try {
    const done = await db.query(stmt, [JSON.stringify(rows)]);
    return { applied: done.length, skipped: rows.length - done.length, errors: [] };
  } catch {
    // Satu baris bermasalah jangan menggagalkan satu potongan: ulangi baris per baris dan laporkan yang gagal.
    let applied = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (const row of rows) {
      try {
        const done = await db.query(stmt, [JSON.stringify([row])]);
        if (done.length) applied += 1; else skipped += 1;
      } catch (err) {
        skipped += 1;
        if (errors.length < 5) errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    return { applied, skipped, errors };
  }
}

/** Setelah data masuk, nomor urut otomatis (id) harus melanjutkan dari id terbesar agar data baru tidak bentrok. */
export async function restoreFinalize() {
  await requireBackupAdmin();
  const db = await sql();
  let fixed = 0;
  for (const table of await listTables(true)) {
    const serial = await db.query<{ name: string }>(
      `select column_name as name from information_schema.columns
        where table_schema = 'public' and table_name = $1 and column_default like 'nextval(%'`,
      [table],
    );
    for (const { name } of serial) {
      const seq = await db.query<{ s: string | null }>(`select pg_get_serial_sequence($1, $2) as s`, [q(table), name]);
      const seqName = seq[0]?.s;
      if (!seqName) continue;
      const max = await db.query<{ m: number | null }>(`select max(${q(name)})::bigint as m from ${q(table)}`);
      const m = Number(max[0]?.m ?? 0);
      if (!m) continue;
      const cur = await db.query<{ lv: number }>(`select last_value::bigint as lv from ${seqName}`);
      if (m > Number(cur[0]?.lv ?? 0)) {
        await db.query(`select setval($1::regclass, $2, true)`, [seqName, m]);
        fixed += 1;
      }
    }
  }
  return { sequencesFixed: fixed };
}

export async function logBackup(data: { kind: "export" | "restore"; tables: number; rows: number; bytes: number; encrypted: boolean; note: string }) {
  const me = await requireBackupAdmin();
  const db = await sql();
  await db.query(
    `insert into backup_log (kind, username, name, tables, rows, bytes, encrypted, note) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [data.kind, me.username, me.name, data.tables, data.rows, data.bytes, data.encrypted, data.note.slice(0, 500)],
  );
  await db.query(`insert into audit_log (username, name, action) values ($1, $2, $3)`, [
    me.username,
    me.name,
    data.kind === "export" ? `Backup data (${data.rows} baris, ${data.tables} tabel)` : `Pemulihan data dari backup (${data.rows} baris, ${data.tables} tabel) ${data.note}`.trim(),
  ]);
  return { ok: true };
}

export async function getBackupStatus() {
  await requireBackupAdmin();
  const db = await sql();
  const recent = await db.query<{ id: number; ts: string; kind: string; name: string; tables: number; rows: number; bytes: number; encrypted: boolean; note: string }>(
    `select id, to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ts, kind, name, tables, rows, bytes, encrypted, note from backup_log order by id desc limit 8`,
  );
  const last = await db.query<{ ts: string }>(`select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ts from backup_log where kind = 'export' order by id desc limit 1`);
  return { recent, lastExportAt: last[0]?.ts ?? null };
}
