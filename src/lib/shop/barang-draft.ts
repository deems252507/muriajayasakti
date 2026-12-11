/**
 * Deteksi draf form Tambah/Ubah Barang.
 *
 * Draf hanya ada kalau isi form BENAR-BENAR berbeda dari saat form dibuka. Pilihan "Satu satuan / Dua satuan"
 * (Pcs / Dus) tidak dihitung kalau kolom satuan kedua belum diisi apa-apa, jadi cuma mengeklik tombol itu
 * tidak lagi membuat draf.
 */
type Form = Record<string, unknown> & { satuanAlt?: string; isiSatuanAlt?: number; hargaJualAlt?: number };

export type DraftChange = { label: string; from: string; to: string };

const FIELDS: Array<[string, string]> = [
  ["nama", "Nama"],
  ["partNumber", "Part number"],
  ["partNumbersAlt", "Part number lain"],
  ["kategori", "Kategori"],
  ["merek", "Merek"],
  ["satuan", "Satuan"],
  ["stok", "Stok toko"],
  ["stokMin", "Stok minimum"],
  ["hargaBeli", "Harga beli"],
  ["hargaJual", "Harga jual"],
  ["satuanAlt", "Nama satuan kedua"],
  ["isiSatuanAlt", "Isi satuan kedua"],
  ["hargaJualAlt", "Harga jual satuan kedua"],
  ["pajakStatus", "Status pajak"],
  ["kodePajak", "Kode pajak"],
  ["keterangan", "Keterangan"],
];

const NUMERIC = new Set(["stok", "stokMin", "hargaBeli", "hargaJual", "isiSatuanAlt", "hargaJualAlt"]);

/** Satuan kedua yang tidak dipakai (mode "Satu satuan") dianggap kosong, sama seperti saat disimpan. */
function effective(f: Form, dus: boolean): Form {
  return dus ? f : { ...f, satuanAlt: "", isiSatuanAlt: 0, hargaJualAlt: 0 };
}

function parseBase(baseJson: string): Form | null {
  try { return JSON.parse(baseJson) as Form; } catch { return null; }
}

/** Form saat dibuka memakai "Dua satuan" kalau barangnya sudah punya satuan kedua. */
function baseUsesDus(base: Form) {
  return Boolean(base.satuanAlt && Number(base.isiSatuanAlt) > 0);
}

const show = (key: string, v: unknown) => {
  if (v == null || v === "" || (NUMERIC.has(key) && Number(v) === 0 && key !== "stok" && key !== "stokMin")) return "(kosong)";
  return NUMERIC.has(key) ? Number(v).toLocaleString("id-ID") : String(v);
};

/** Daftar perubahan nyata: kolom apa, dari apa, jadi apa. */
export function draftChanges(form: Form, useDus: boolean, baseJson: string): DraftChange[] {
  const base = parseBase(baseJson);
  if (!base) return [];
  const a = effective(base, baseUsesDus(base));
  const b = effective(form, useDus);
  const out: DraftChange[] = [];
  for (const [key, label] of FIELDS) {
    const from = a[key] ?? (NUMERIC.has(key) ? 0 : "");
    const to = b[key] ?? (NUMERIC.has(key) ? 0 : "");
    if (NUMERIC.has(key) ? Number(from) !== Number(to) : String(from).trim() !== String(to).trim()) {
      out.push({ label, from: show(key, from), to: show(key, to) });
    }
  }
  // Harga varian: dibandingkan per id varian; kosong dan tidak ada dianggap sama.
  const va = (a.varianHarga ?? {}) as Record<string, string>;
  const vb = (b.varianHarga ?? {}) as Record<string, string>;
  const ids = new Set([...Object.keys(va), ...Object.keys(vb)]);
  let berubah = 0;
  for (const id of ids) if (String(va[id] ?? "") !== String(vb[id] ?? "")) berubah += 1;
  if (berubah) out.push({ label: "Harga varian", from: "sebelumnya", to: `${berubah} harga diubah` });
  return out;
}

export function isBarangDraft(form: Form, useDus: boolean, baseJson: string) {
  return draftChanges(form, useDus, baseJson).length > 0;
}
