/**
 * Sisi browser untuk backup & pemulihan: menyusun file, kompres (gzip), enkripsi (AES-GCM, kunci dari
 * kata sandi lewat PBKDF2), membaca file backup, dan mengirim data ke server per potongan kecil.
 *
 * Format file:
 *  - tanpa kata sandi : JSON biasa (.json), bisa dibuka di editor teks.
 *  - dengan kata sandi: "MJSBK1" + flag(1) + salt(16) + iv(12) + isi terenkripsi (JSON yang di-gzip).
 */
import { backupManifest, backupReadPage, logBackup, restoreChunk, restoreFinalize, restorePlan } from "@/lib/shop/api";

export type BackupFile = {
  format: "mjs-backup";
  version: 1;
  createdAt: string;
  createdBy: string;
  migrations: string[];
  includeChat: boolean;
  tables: Record<string, { count: number; rows: Record<string, unknown>[] }>;
};

export type Progress = (text: string, percent: number) => void;

const MAGIC = new TextEncoder().encode("MJSBK1");
const FLAG_GZIP = 1;
const PBKDF2_ITER = 310_000;
const SEND_BYTES = 1_200_000; // batas isi satu kiriman ke server (batas Vercel ~4,5 MB)

export class NeedPassphraseError extends Error {
  constructor() { super("File ini terenkripsi. Masukkan kata sandi backup."); }
}

const buf = (u: Uint8Array) => u as unknown as BufferSource;

async function deriveKey(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: buf(salt), iterations: PBKDF2_ITER, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function pipe(data: Uint8Array, transform: CompressionStream | DecompressionStream) {
  const stream = new Blob([buf(data)]).stream().pipeThrough(transform as unknown as ReadableWritablePair<Uint8Array, BufferSource>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const canGzip = () => typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

export async function encodeBackup(json: string, passphrase: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(json);
  if (!passphrase) return raw;
  const gz = canGzip();
  const body = gz ? await pipe(raw, new CompressionStream("gzip")) : raw;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv) }, key, buf(body)));
  const out = new Uint8Array(MAGIC.length + 1 + 16 + 12 + cipher.length);
  out.set(MAGIC, 0);
  out[MAGIC.length] = gz ? FLAG_GZIP : 0;
  out.set(salt, MAGIC.length + 1);
  out.set(iv, MAGIC.length + 17);
  out.set(cipher, MAGIC.length + 29);
  return out;
}

export function isEncrypted(bytes: Uint8Array) {
  return MAGIC.every((b, i) => bytes[i] === b);
}

export async function decodeBackup(bytes: Uint8Array, passphrase: string): Promise<BackupFile> {
  let text: string;
  if (isEncrypted(bytes)) {
    if (!passphrase) throw new NeedPassphraseError();
    const flags = bytes[MAGIC.length];
    const salt = bytes.slice(MAGIC.length + 1, MAGIC.length + 17);
    const iv = bytes.slice(MAGIC.length + 17, MAGIC.length + 29);
    const cipher = bytes.slice(MAGIC.length + 29);
    let plain: Uint8Array;
    try {
      const key = await deriveKey(passphrase, salt);
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(iv) }, key, buf(cipher)));
    } catch {
      throw new Error("Kata sandi salah, atau file backup rusak.");
    }
    if (flags & FLAG_GZIP) {
      if (!canGzip()) throw new Error("Browser ini belum bisa membuka file terkompres. Pakai Chrome / Safari versi terbaru.");
      plain = await pipe(plain, new DecompressionStream("gzip"));
    }
    text = new TextDecoder().decode(plain);
  } else {
    text = new TextDecoder().decode(bytes);
  }
  let data: BackupFile;
  try { data = JSON.parse(text) as BackupFile; } catch { throw new Error("File bukan backup yang valid."); }
  if (data?.format !== "mjs-backup" || typeof data.tables !== "object" || !data.tables) throw new Error("File bukan backup Muria Jaya Sakti.");
  if (data.version !== 1) throw new Error("Versi file backup tidak dikenal. Perbarui aplikasi dulu.");
  return data;
}

export type ExportResult = { blob: Blob; filename: string; tables: number; rows: number; bytes: number; encrypted: boolean };

export async function runExport(opts: { includeChat: boolean; passphrase: string; createdBy: string; onProgress?: Progress; log?: boolean }): Promise<ExportResult> {
  const say = opts.onProgress ?? (() => {});
  say("Membaca daftar data...", 1);
  const man = await backupManifest({ data: { includeChat: opts.includeChat } });
  const totalRows = man.tables.reduce((s, t) => s + t.count, 0) || 1;
  const out: BackupFile = {
    format: "mjs-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    createdBy: opts.createdBy,
    migrations: man.migrations,
    includeChat: opts.includeChat,
    tables: {},
  };
  let done = 0;
  for (const t of man.tables) {
    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; offset < t.count; offset += t.pageSize) {
      const page = await backupReadPage({ data: { table: t.name, offset, limit: t.pageSize } });
      rows.push(...page.rows);
      done += page.rows.length;
      say(`Mengambil ${t.name} (${rows.length}/${t.count})`, Math.min(90, 2 + Math.round((done / totalRows) * 88)));
      if (!page.rows.length) break;
    }
    // Baris bisa bertambah saat proses berjalan; pastikan data terbaru di akhir tabel ikut (maks. 1 putaran tambahan).
    const tail = await backupReadPage({ data: { table: t.name, offset: rows.length, limit: t.pageSize } });
    rows.push(...tail.rows);
    out.tables[t.name] = { count: rows.length, rows };
  }
  say(opts.passphrase ? "Mengompres dan mengenkripsi..." : "Menyusun file...", 93);
  const bytes = await encodeBackup(JSON.stringify(out), opts.passphrase);
  const stamp = new Date().toLocaleString("sv-SE", { hour12: false }).replace(/[: ]/g, (c) => (c === " " ? "_" : "-"));
  const filename = `backup-mjs-${stamp}${opts.passphrase ? ".mjsbackup" : ".json"}`;
  const rowCount = Object.values(out.tables).reduce((s, t) => s + t.rows.length, 0);
  const result: ExportResult = {
    blob: new Blob([buf(bytes)], { type: "application/octet-stream" }),
    filename,
    tables: Object.keys(out.tables).length,
    rows: rowCount,
    bytes: bytes.length,
    encrypted: Boolean(opts.passphrase),
  };
  if (opts.log !== false) {
    await logBackup({ data: { kind: "export", tables: result.tables, rows: result.rows, bytes: result.bytes, encrypted: result.encrypted, note: opts.includeChat ? "dengan chat" : "tanpa chat" } }).catch(() => {});
  }
  say("Selesai", 100);
  return result;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function readBackupFile(file: File, passphrase: string): Promise<BackupFile> {
  return decodeBackup(new Uint8Array(await file.arrayBuffer()), passphrase);
}

export type BackupSummary = { createdAt: string; createdBy: string; tables: Array<{ name: string; count: number }>; rows: number; newerThanApp: string[]; unknownTables: string[] };

export async function summarizeBackup(data: BackupFile): Promise<BackupSummary> {
  const names = Object.keys(data.tables);
  const plan = await restorePlan({ data: { tables: names } });
  return {
    createdAt: data.createdAt,
    createdBy: data.createdBy,
    tables: plan.order.map((name) => ({ name, count: data.tables[name]?.rows?.length ?? 0 })),
    rows: names.reduce((s, n) => s + (data.tables[n]?.rows?.length ?? 0), 0),
    newerThanApp: (data.migrations ?? []).filter((m) => !plan.migrations.includes(m)),
    unknownTables: plan.unknown,
  };
}

export type RestoreReport = { applied: number; skipped: number; tables: number; errors: string[]; notes: string[] };

export async function runRestore(data: BackupFile, mode: "gabung" | "timpa", onProgress?: Progress): Promise<RestoreReport> {
  const say = onProgress ?? (() => {});
  const names = Object.keys(data.tables);
  const plan = await restorePlan({ data: { tables: names } });
  const total = plan.order.reduce((s, n) => s + (data.tables[n]?.rows?.length ?? 0), 0) || 1;
  const report: RestoreReport = { applied: 0, skipped: 0, tables: 0, errors: [], notes: [] };
  let done = 0;
  for (const table of plan.order) {
    const rows = data.tables[table]?.rows ?? [];
    if (!rows.length) continue;
    report.tables += 1;
    let batch: Record<string, unknown>[] = [];
    let size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const res = await restoreChunk({ data: { table, mode, rows: batch } });
      report.applied += res.applied;
      report.skipped += res.skipped;
      for (const e of res.errors) if (report.errors.length < 20) report.errors.push(`${table}: ${e}`);
      if (res.note && !report.notes.includes(`${table}: ${res.note}`)) report.notes.push(`${table}: ${res.note}`);
      done += batch.length;
      say(`Memulihkan ${table}`, Math.min(97, Math.round((done / total) * 97)));
      batch = [];
      size = 0;
    };
    for (const row of rows) {
      const len = JSON.stringify(row).length;
      if (batch.length && size + len > SEND_BYTES) await flush();
      batch.push(row);
      size += len;
    }
    await flush();
  }
  say("Merapikan nomor urut...", 98);
  await restoreFinalize();
  await logBackup({ data: { kind: "restore", tables: report.tables, rows: report.applied, bytes: 0, encrypted: false, note: `mode ${mode}, dilewati ${report.skipped}` } }).catch(() => {});
  say("Selesai", 100);
  return report;
}
