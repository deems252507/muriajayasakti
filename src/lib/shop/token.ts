/**
 * Token unik untuk satu percobaan simpan transaksi. Dikirim bersama data; server mengingat hasilnya,
 * jadi kalau permintaan yang sama masuk dua kali (klik ulang, jaringan putus setelah server menyimpan)
 * server mengembalikan nota yang sama, bukan membuat nota baru.
 */
export function newRequestToken(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* lanjut ke cadangan */
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
