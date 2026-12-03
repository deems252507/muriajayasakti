import { useEffect, useRef, useState } from "react";

const PREFIX = "mjs:";
const HOUR = 60 * 60 * 1000;

/**
 * Draf pekerjaan (keranjang kasir, transaksi manual, semua form Tambah/Ubah) disimpan di localStorage, bukan sessionStorage,
 * supaya tetap ada setelah browser tertutup, komputer mati mendadak, atau sesi login habis. Syaratnya:
 *  - dipisah per akun (kasir lain yang masuk di komputer yang sama tidak melihat draf orang lain),
 *  - dibuang otomatis kalau tidak disentuh melebihi batas umur (kasir/manual 12 jam, form 24 jam), supaya draf kemarin tidak muncul lagi.
 * Sisanya (kolom cari, filter, halaman) tetap per tab di sessionStorage.
 */
function draftTtl(key: string): number {
  if (/^(kasir|manual):/.test(key)) return 12 * HOUR;
  if (key.includes(":form:")) return 24 * HOUR;
  return 0;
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

function load<T>(key: string): { found: boolean; value?: T } {
  try {
    const { store, name, ttl } = slot(key);
    const raw = store.getItem(name);
    if (raw == null) return { found: false };
    if (!ttl) return { found: true, value: JSON.parse(raw) as T };
    const env = JSON.parse(raw) as { t?: number; v?: T };
    if (typeof env?.t !== "number" || Date.now() - env.t > ttl) { store.removeItem(name); return { found: false }; }
    return { found: true, value: env.v as T };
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
  } catch { /* storage penuh/diblokir: abaikan */ }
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

/** Hapus semua ingatan pencarian/draf akun ini (dipanggil saat keluar akun lewat tombol Keluar). Keluar karena sesi habis tidak lewat sini, jadi draf tetap aman. */
export function clearPersistedState() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch { /* abaikan */ }
  try {
    const mine = `${PREFIX}${owner}:`;
    for (const key of Object.keys(localStorage)) if (key.startsWith(mine)) localStorage.removeItem(key);
  } catch { /* abaikan */ }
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
