import { useEffect, useRef, useState } from "react";
import { isBarangDraft } from "@/lib/shop/barang-draft";

const PREFIX = "mjs:";
const HOUR = 60 * 60 * 1000;

/**
 * Draf pekerjaan (keranjang kasir, transaksi manual, semua form Tambah/Ubah) disimpan di localStorage, bukan sessionStorage,
 * supaya tetap ada setelah browser tertutup, komputer mati mendadak, atau sesi login habis. Syaratnya:
 *  - dipisah per akun (kasir lain yang masuk di komputer yang sama tidak melihat draf orang lain),
 *  - dibuang otomatis kalau tidak disentuh melebihi batas umur (kasir/manual 7 hari, form 14 hari), supaya draf kemarin tidak muncul lagi.
 * Sisanya (kolom cari, filter, halaman) tetap per tab di sessionStorage.
 */
function draftTtl(key: string): number {
  if (/^(kasir|manual):/.test(key)) return 7 * 24 * HOUR;
  if (key.includes(":form:") || key.includes(":draft:")) return 14 * 24 * HOUR;
  return 0;
}

/** Kegagalan menyimpan draf (penyimpanan penuh/diblokir). Dipantau supaya layar bisa memperingatkan petugas, bukan diam-diam gagal. */
let saveFailed = false;
const failListeners = new Set<() => void>();
function setSaveFailed(next: boolean) {
  if (saveFailed === next) return;
  saveFailed = next;
  failListeners.forEach((fn) => fn());
}
/** True kalau penyimpanan draf terakhir gagal. */
export function useDraftSaveFailed() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sync = () => setFailed(saveFailed);
    sync();
    failListeners.add(sync);
    return () => { failListeners.delete(sync); };
  }, []);
  return failed;
}

let owner = "";
/** Dipanggil begitu akun yang masuk diketahui (sebelum halaman tampil), juga membuang draf yang sudah kedaluwarsa. */
export function setPersistUser(username: string) {
  if (owner === username) return;
  owner = username;
  try {
    const now = Date.now();
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PREFIX)) continue;
      const rest = k.slice(PREFIX.length);
      const key = rest.slice(rest.indexOf(":") + 1);
      const ttl = draftTtl(key);
      if (!ttl) continue;
      try {
        const env = JSON.parse(localStorage.getItem(k) ?? "null") as { t?: number } | null;
        if (!env || typeof env.t !== "number" || now - env.t > ttl) localStorage.removeItem(k);
      } catch { localStorage.removeItem(k); }
    }
  } catch { /* abaikan */ }
}

function slot(key: string) {
  const ttl = draftTtl(key);
  return ttl
    ? { store: localStorage, name: `${PREFIX}${owner}:${key}`, ttl }
    : { store: sessionStorage, name: PREFIX + key, ttl: 0 };
}

function load<T>(key: string): { found: boolean; value?: T; at?: number } {
  try {
    const { store, name, ttl } = slot(key);
    const raw = store.getItem(name);
    if (raw == null) return { found: false };
    if (!ttl) return { found: true, value: JSON.parse(raw) as T };
    const env = JSON.parse(raw) as { t?: number; v?: T };
    if (typeof env?.t !== "number" || Date.now() - env.t > ttl) { store.removeItem(name); return { found: false }; }
    return { found: true, value: env.v as T, at: env.t };
  } catch {
    return { found: false };
  }
}

function save(key: string, value: unknown) {
  try {
    const { store, name, ttl } = slot(key);
    if (!ttl) { store.setItem(name, JSON.stringify(value)); return; }
    // Waktu hanya diperbarui kalau isinya benar-benar berubah, jadi sekadar membuka halaman tidak memperpanjang umur draf lama.
    const v = JSON.stringify(value);
    let t = Date.now();
    try {
      const old = JSON.parse(store.getItem(name) ?? "null") as { t?: number; v?: unknown } | null;
      if (old && typeof old.t === "number" && JSON.stringify(old.v) === v) t = old.t;
    } catch { /* pakai waktu sekarang */ }
    store.setItem(name, JSON.stringify({ t, v: value }));
    setSaveFailed(false);
  } catch {
    // Penyimpanan penuh/diblokir: jangan diam. Tandai supaya layar menampilkan peringatan.
    setSaveFailed(true);
  }
}

function drop(key: string) {
  try { const { store, name } = slot(key); store.removeItem(name); } catch { /* abaikan */ }
}

/**
 * Seperti useState, tapi nilainya diingat selama tab browser masih terbuka.
 * Dipakai untuk kolom cari, filter, dan draf nota supaya tidak hilang saat pindah halaman.
 * Dibaca setelah halaman tampil (bukan saat render pertama) agar aman dengan SSR.
 */
export function usePersistedState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = load<T>(key);
    if (saved.found) setValue(saved.value as T);
    setReady(true);
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    save(key, value);
  }, [key, value, ready]);

  return [value, setValue, ready] as const;
}

/**
 * Nomor halaman daftar yang diingat selama tab terbuka, jadi setelah pindah menu lalu kembali tetap di halaman yang sama.
 * resetOn = nilai filter/cari/urutan. Begitu salah satunya BERUBAH (oleh pengguna), halaman kembali ke 1.
 * Saat nilai-nilai itu dipulihkan dari ingatan, halaman TIDAK direset. Kalau filter yang tersimpan beda dengan filter
 * sekarang (mis. riwayat satu barang dibuka dari menu lain), halaman lama dibuang supaya tidak menampilkan halaman yang salah.
 * Elemen ketiga (ready) true setelah semua ingatan terbaca: tahan dulu permintaan data sampai itu supaya tidak ada
 * permintaan awal dengan filter kosong yang bisa menimpa hasil yang benar.
 */
export function usePersistedPage(key: string, resetOn: readonly unknown[] = []) {
  const [page, setPage, ready] = usePersistedState<number>(key, 1);
  const [savedSig, setSavedSig, sigReady] = usePersistedState<string | null>(key + ":sig", null);
  const sig = JSON.stringify(resetOn);
  const seen = useRef<string | null>(null);
  const track = resetOn.length > 0;

  useEffect(() => {
    if (!track || !ready || !sigReady) return;
    if (seen.current === null) {
      seen.current = sig;
      if (savedSig !== null && savedSig !== sig) setPage(1);
      setSavedSig(sig);
      return;
    }
    if (seen.current !== sig) {
      seen.current = sig;
      setPage(1);
      setSavedSig(sig);
    }
  }, [track, ready, sigReady, sig, savedSig, setPage, setSavedSig]);

  return [page, setPage, ready && sigReady] as const;
}

/**
 * Halaman tersimpan lebih besar dari jumlah halaman sekarang (data menyusut, mis. barang dihapus): turunkan ke halaman terakhir.
 * total kosong/0 dianggap "data belum dimuat" dan diabaikan (beberapa halaman memulai totalnya dari 0 sebelum data tiba).
 */
export function useClampPage(page: number, setPage: (p: number) => void, total: number | undefined, perPage: number | undefined) {
  useEffect(() => {
    if (!total || !perPage) return;
    const pages = Math.max(1, Math.ceil(total / perPage));
    if (page > pages) setPage(pages);
  }, [page, total, perPage, setPage]);
}

/**
 * Dipanggil saat keluar akun lewat tombol Keluar: hanya membuang ingatan pencarian/filter tab ini (sessionStorage).
 * Draf pekerjaan (localStorage, terpisah per akun) SENGAJA dibiarkan, supaya keluar akun, mati lampu, atau tab
 * tertutup tidak pernah menghilangkan isian yang belum disimpan. Draf hanya hilang saat disimpan, dibuang
 * lewat tombol "Buang draf", atau melewati batas umurnya.
 */
export function clearPersistedState() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch { /* abaikan */ }
}

/** Baca sebuah draf beserta waktu terakhir diubah (ms). */
export function readPersistedAt<T>(key: string): { value: T; at: number } | null {
  const r = load<T>(key);
  return r.found ? { value: r.value as T, at: r.at ?? Date.now() } : null;
}

/** Semua draf akun ini yang kuncinya diawali prefix (mis. "riwayat:draft:"), terbaru dulu. */
export function listDrafts<T = unknown>(prefix: string): Array<{ id: string; value: T; at: number }> {
  const out: Array<{ id: string; value: T; at: number }> = [];
  try {
    const base = `${PREFIX}${owner}:${prefix}`;
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(base)) continue;
      const id = k.slice(base.length);
      const r = load<T>(prefix + id);
      if (r.found) out.push({ id, value: r.value as T, at: r.at ?? 0 });
    }
  } catch { /* abaikan */ }
  return out.sort((a, b) => b.at - a.at);
}

/** Baca/tulis/hapus satu ingatan dengan kunci yang dibentuk saat berjalan (mis. draf per faktur). */
export function readPersisted<T>(key: string): T | null {
  const r = load<T>(key);
  return r.found ? (r.value as T) : null;
}
export function writePersisted(key: string, value: unknown) {
  save(key, value);
}
export function removePersisted(key: string) {
  drop(key);
}

/** Menu (rute) yang punya draf belum disimpan di perangkat ini, untuk penanda "Draf" di menu samping. */
export function draftRoutes(): string[] {
  const filled = (key: string) => {
    const v = readPersisted<unknown>(key);
    if (v == null) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "string") return v.trim().length > 0;
    return false;
  };
  const named = (key: string) => {
    const v = readPersisted<{ nama?: string }>(key);
    return !!v && typeof v.nama === "string" && v.nama.trim().length > 0;
  };
  const has = (key: string) => readPersisted<unknown>(key) != null;
  // Form Tambah/Ubah: draf hanya kalau isinya benar-benar berbeda dari saat form dibuka, dan jendelanya sudah ditutup.
  const changed = (dataKey: string, baseKey: string, openKey: string, empty: string) => {
    if (readPersisted<boolean>(openKey) === true) return false;
    const v = readPersisted<unknown>(dataKey);
    if (v == null) return false;
    const base = readPersisted<string>(baseKey) ?? empty;
    return JSON.stringify(v) !== base;
  };
  const out: string[] = [];
  if (filled("kas:form:kasAwal") || filled("kas:form:counted") || filled("kas:form:jumlah") || filled("kas:form:keluarJumlah") || filled("kas:form:ket") || filled("kas:form:keluarKet")) out.push("/kas");
  // Memuat nota saja (semua jumlah 0) belum dianggap draf.
  if ((readPersisted<Array<{ qty: number }>>("retur-jual:form:lines") ?? []).some((x) => x.qty > 0) || filled("retur-jual:form:exchange")) out.push("/retur");
  if (has("riwayat:form:manual") || has("riwayat:form:sale") || listDrafts("riwayat:draft:").length > 0) out.push("/riwayat");
  if (has("bon:form:edit") || listDrafts("bon:draft:").length > 0) out.push("/bon");
  if (listDrafts("alokasi:draft:").length > 0) out.push("/alokasi");
  if (listDrafts("gudang:draft:").length > 0) out.push("/gudang");
  if (filled("pemasok:form:items") || filled("pemasok:form:invoiceNo") || (readPersisted<Array<{ qty: number }>>("retur:form:items") ?? []).some((x) => x.qty > 0)) out.push("/pemasok");
  if (filled("manual:items")) out.push("/manual");
  if (filled("kasir:cart") || listDrafts("kasir:draft:").length > 0) out.push("/kasir");
  if (named("barang:form:data") && readPersisted<boolean>("barang:form:open") !== true && isBarangDraft(readPersisted<Record<string, unknown>>("barang:form:data") ?? {}, readPersisted<boolean>("barang:form:useDus") === true, readPersisted<string>("barang:form:base") ?? "")) out.push("/barang");
  if (named("mitra:form:data") && changed("mitra:form:data", "mitra:form:base", "mitra:form:open", "")) out.push("/mitra");
  return out;
}

/** Daftar rute berdraf, disegarkan tiap 2 detik dan saat tab lain mengubah penyimpanan. */
export function useDraftRoutes() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    const tick = () => setList((prev) => { const next = draftRoutes(); return next.join("|") === prev.join("|") ? prev : next; });
    tick();
    const timer = setInterval(tick, 2000);
    window.addEventListener("storage", tick);
    return () => { clearInterval(timer); window.removeEventListener("storage", tick); };
  }, []);
  return list;
}
