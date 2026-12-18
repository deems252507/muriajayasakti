import { useSyncExternalStore } from "react";
import { reportSlow } from "@/lib/shop/use-network";

/** Penyimpanan yang sedang menunggu balasan server (untuk pita "Sedang menyimpan" di semua halaman). */
let pending = 0;
let since = 0;
const subs = new Set<() => void>();
let snap = { count: 0, since: 0 };
function emit() {
  snap = { count: pending, since };
  subs.forEach((f) => f());
}
export function usePendingSaves() {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => snap,
    () => snap,
  );
}

/** Batas tunggu simpan transaksi habis. Permintaannya sendiri TIDAK dibatalkan: server mungkin tetap menyimpannya. */
export class SaveTimeoutError extends Error {
  constructor() {
    super("Waktu tunggu simpan habis");
    this.name = "SaveTimeoutError";
  }
}

/**
 * Menunggu hasil simpan paling lama `ms` (bawaan 20 detik), supaya tombol tidak menggantung di "Menyimpan..."
 * saat jaringan lelet. Kalau lewat, melempar SaveTimeoutError. Permintaan yang sudah terkirim tetap berjalan di
 * server, jadi pesan ke pengguna harus bilang "belum ada konfirmasi", bukan "gagal".
 */
export function withTimeout<T>(promise: Promise<T>, ms = 20_000): Promise<T> {
  if (pending++ === 0) since = Date.now();
  emit();
  const done = () => { pending = Math.max(0, pending - 1); emit(); };
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { done(); reportSlow(); reject(new SaveTimeoutError()); }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        done();
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        done();
        reject(error);
      },
    );
  });
}

/**
 * True kalau kegagalan berasal dari jaringan (bukan penolakan server seperti "stok tidak cukup"): batas waktu habis,
 * fetch gagal (TypeError), atau browser sedang offline. Dalam kasus ini hasilnya tidak pasti: data bisa jadi sudah tersimpan.
 */
export function isNetworkError(error: unknown): boolean {
  return error instanceof SaveTimeoutError || error instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);
}
