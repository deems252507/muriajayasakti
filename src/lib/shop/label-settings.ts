/** Isi label barcode yang dicetak dari Daftar Sparepart. Disimpan di database (berlaku untuk semua akun). */
export type LabelFields = {
  /** Cetak label satuan ini sama sekali? */
  aktif: boolean;
  nama: boolean;
  merek: boolean;
  partNumber: boolean;
  kodePajak: boolean;
  barcode: boolean;
  kodeBarcode: boolean;
  harga: boolean;
};

/** Label satuan kecil (Pcs) dan satuan besar (Dus) diatur sendiri-sendiri. */
export type LabelOptions = { pcs: LabelFields; dus: LabelFields; ukuran: LabelSize; gaya: LabelStyle };

/** susunan: "kertas" = banyak label berjajar dalam satu kertas (printer biasa/A4); "halaman" = tiap label satu halaman (printer label). */
/** Ukuran kertas label. Tinggi 0 = otomatis mengikuti isi. Skala teks dalam persen; 0 = otomatis mengikuti lebar kotak (70 mm = 100%). */
export type LabelSize = { lebar: number; tinggi: number; skala: number; kotak: boolean; jumlah: number; susunan: "kertas" | "halaman" };
export const SIZE_DEFAULTS: LabelSize = { lebar: 70, tinggi: 0, skala: 0, kotak: true, jumlah: 1, susunan: "kertas" };
export const SIZE_LIMITS = { lebar: [20, 210], tinggi: [0, 297], skala: [0, 250], jumlah: [1, 200] } as const;

const clampInt = (v: unknown, [min, max]: readonly [number, number], fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

export function cleanLabelSize(raw: unknown): LabelSize {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  let tinggi = clampInt(src.tinggi, SIZE_LIMITS.tinggi, SIZE_DEFAULTS.tinggi);
  if (tinggi > 0 && tinggi < 15) tinggi = 15;
  let skala = clampInt(src.skala, SIZE_LIMITS.skala, SIZE_DEFAULTS.skala);
  if (skala > 0 && skala < 20) skala = 20;
  return {
    lebar: clampInt(src.lebar, SIZE_LIMITS.lebar, SIZE_DEFAULTS.lebar),
    tinggi,
    skala,
    kotak: typeof src.kotak === "boolean" ? src.kotak : SIZE_DEFAULTS.kotak,
    jumlah: clampInt(src.jumlah, SIZE_LIMITS.jumlah, SIZE_DEFAULTS.jumlah),
    susunan: src.susunan === "halaman" ? "halaman" : "kertas",
  };
}

/* ---------------------------------------------------------------------------------------------
 * Gaya huruf label: ukuran, ketebalan, warna, dll untuk tiap bagian label. Diatur Admin di
 * Pengaturan > Label Barcode, disimpan bersama isi label (kolom shop_profile.label_barcode).
 * Ukuran dalam px pada skala teks 100% (label 70 mm); saat mencetak ikut dikali skala teks (%).
 * ------------------------------------------------------------------------------------------- */
export const TEBAL_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 400, label: "Normal" },
  { value: 500, label: "Sedang" },
  { value: 600, label: "Semi tebal" },
  { value: 700, label: "Tebal" },
  { value: 800, label: "Sangat tebal" },
  { value: 900, label: "Paling tebal" },
];
export const WARNA_OPTIONS = [
  { value: "hitam", label: "Hitam", css: "#111111" },
  { value: "abuTua", label: "Abu tua", css: "#374151" },
  { value: "abu", label: "Abu-abu", css: "#6b7280" },
] as const;
export type LabelWarna = (typeof WARNA_OPTIONS)[number]["value"];
export const FONT_OPTIONS = [
  { value: "segoe", label: "Segoe UI (bawaan)", css: '"Segoe UI", Arial, Helvetica, sans-serif' },
  { value: "arial", label: "Arial", css: "Arial, Helvetica, sans-serif" },
  { value: "tahoma", label: "Tahoma", css: 'Tahoma, "Segoe UI", Arial, sans-serif' },
  { value: "times", label: "Times New Roman", css: '"Times New Roman", Times, serif' },
  { value: "courier", label: "Courier New", css: 'Consolas, "Courier New", monospace' },
] as const;
export type LabelFont = (typeof FONT_OPTIONS)[number]["value"];

export type TextStyle = { ukuran: number; tebal: number; miring: boolean; kapital: boolean; spasi: number; warna: LabelWarna };
export type TextKey = "nama" | "sub" | "pajak" | "kodeBarcode" | "harga" | "rp" | "satuan";
export type LabelStyle = Record<TextKey, TextStyle> & {
  font: LabelFont;
  rata: "tengah" | "kiri";
  /** Maksimum baris nama barang (sisanya dipotong). */
  barisNama: number;
  /** Tinggi maksimum gambar barcode (mm) pada skala 100%. */
  barTinggi: number;
  /** Ketebalan garis barcode (1 = tipis, 4 = tebal). */
  barTebal: number;
  /** Garis pemisah di atas harga. */
  garisHarga: boolean;
  /** Merek dan part number di baris sendiri-sendiri (bukan satu baris dipisah titik). */
  subPisah: boolean;
};

const ts = (ukuran: number, tebal: number, spasi: number, warna: LabelWarna): TextStyle => ({ ukuran, tebal, miring: false, kapital: false, spasi, warna });
/** Sama persis dengan tampilan sebelum gaya bisa diatur. */
export const GAYA_DEFAULTS: LabelStyle = {
  nama: ts(14, 800, 0.1, "hitam"),
  sub: ts(10.5, 400, 0, "abuTua"),
  pajak: ts(10, 700, 0.4, "hitam"),
  kodeBarcode: ts(15, 400, 0, "hitam"),
  harga: ts(22, 800, 0.2, "hitam"),
  rp: ts(13, 700, 0, "hitam"),
  satuan: ts(10.5, 600, 0, "abuTua"),
  font: "segoe",
  rata: "tengah",
  barisNama: 3,
  barTinggi: 20,
  barTebal: 2,
  garisHarga: true,
  subPisah: false,
};
/** Teks lebih tebal dan jelas: untuk label yang dicetak kecil. */
export const GAYA_TEBAL: LabelStyle = {
  ...GAYA_DEFAULTS,
  nama: ts(14, 900, 0.1, "hitam"),
  sub: ts(11.5, 700, 0, "hitam"),
  pajak: ts(10, 800, 0.4, "hitam"),
  kodeBarcode: { ...GAYA_DEFAULTS.kodeBarcode, tebal: 700 },
  harga: ts(24, 900, 0.2, "hitam"),
  rp: ts(14, 800, 0, "hitam"),
  satuan: ts(11, 700, 0, "hitam"),
};

export const TEXT_ROWS: Array<{ key: TextKey; label: string; hint: string; min: number; max: number; basic?: boolean }> = [
  { key: "nama", label: "Nama barang", hint: "Judul besar di bagian atas", min: 6, max: 60 },
  { key: "sub", label: "Merek · Part number", hint: "Baris di bawah nama, contoh: G/B MITSUBISHI · PN MK387785", min: 6, max: 40 },
  { key: "pajak", label: "Kode pajak", hint: "Kotak kecil berisi kode pajak", min: 6, max: 40 },
  { key: "kodeBarcode", label: "Angka di bawah barcode", hint: "Contoh: SP-1944-PCS (hanya ukuran dan ketebalan)", min: 8, max: 30, basic: true },
  { key: "harga", label: "Harga", hint: "Angka harga jual", min: 8, max: 60 },
  { key: "rp", label: "Tulisan “Rp”", hint: "Awalan Rp di depan harga", min: 6, max: 40 },
  { key: "satuan", label: "Satuan (/ Pcs)", hint: "Tulisan satuan di belakang harga", min: 6, max: 40 },
];

const clampNum = (v: unknown, min: number, max: number, fallback: number, dec = 1) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const f = 10 ** dec;
  return Math.min(max, Math.max(min, Math.round(n * f) / f));
};

function cleanTextStyle(raw: unknown, def: TextStyle, [min, max]: [number, number]): TextStyle {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const t = typeof src.tebal === "number" ? src.tebal : Number(src.tebal);
  const tebal = Number.isFinite(t) ? TEBAL_OPTIONS.reduce((best, o) => (Math.abs(o.value - t) < Math.abs(best - t) ? o.value : best), TEBAL_OPTIONS[0].value) : def.tebal;
  return {
    ukuran: clampNum(src.ukuran, min, max, def.ukuran, 1),
    tebal,
    miring: typeof src.miring === "boolean" ? src.miring : def.miring,
    kapital: typeof src.kapital === "boolean" ? src.kapital : def.kapital,
    spasi: clampNum(src.spasi, 0, 3, def.spasi, 1),
    warna: WARNA_OPTIONS.some((w) => w.value === src.warna) ? (src.warna as LabelWarna) : def.warna,
  };
}

/** Isian yang tidak ada atau rusak memakai nilai bawaan (= tampilan lama). */
export function cleanLabelGaya(raw: unknown): LabelStyle {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = GAYA_DEFAULTS;
  const out = { ...d } as LabelStyle;
  for (const r of TEXT_ROWS) out[r.key] = cleanTextStyle(src[r.key], d[r.key], [r.min, r.max]);
  out.font = FONT_OPTIONS.some((f) => f.value === src.font) ? (src.font as LabelFont) : d.font;
  out.rata = src.rata === "kiri" ? "kiri" : "tengah";
  out.barisNama = clampInt(src.barisNama, [1, 4], d.barisNama);
  out.barTinggi = clampInt(src.barTinggi, [6, 40], d.barTinggi);
  out.barTebal = clampInt(src.barTebal, [1, 4], d.barTebal);
  out.garisHarga = typeof src.garisHarga === "boolean" ? src.garisHarga : d.garisHarga;
  out.subPisah = typeof src.subPisah === "boolean" ? src.subPisah : d.subPisah;
  return out;
}

const warnaCss = (w: LabelWarna) => WARNA_OPTIONS.find((o) => o.value === w)?.css ?? "#111111";
export const fontCss = (f: LabelFont) => FONT_OPTIONS.find((o) => o.value === f)?.css ?? FONT_OPTIONS[0].css;

/** Gaya satu bagian untuk pratinjau di Pengaturan (skala 100%). */
export function previewTextStyle(t: TextStyle): Record<string, string | number> {
  return { fontSize: `${t.ukuran}px`, fontWeight: t.tebal, fontStyle: t.miring ? "italic" : "normal", textTransform: t.kapital ? "uppercase" : "none", letterSpacing: `${t.spasi}px`, color: warnaCss(t.warna) };
}

/** CSS gaya huruf untuk jendela cetak label. Memakai --s (skala teks) dari jendela cetak. */
export function labelStyleCss(g: LabelStyle): string {
  const rule = (t: TextStyle) => `font-size:calc(${t.ukuran}px * var(--s));font-weight:${t.tebal};font-style:${t.miring ? "italic" : "normal"};text-transform:${t.kapital ? "uppercase" : "none"};letter-spacing:calc(${t.spasi}px * var(--s));color:${warnaCss(t.warna)};`;
  return [
    `body{font-family:${fontCss(g.font)};}`,
    `.label{text-align:${g.rata === "kiri" ? "left" : "center"};}`,
    `.nama{${rule(g.nama)}-webkit-line-clamp:${g.barisNama};}`,
    `.label > .head:only-child .nama:only-child{font-size:calc(${Math.round((g.nama.ukuran * 16) / 14 * 10) / 10}px * var(--s));}`,
    `.sub{${rule(g.sub)}}`,
    `.pajak{${rule(g.pajak)}font-family:Consolas,"Courier New",monospace;}`,
    `.harga{${rule(g.harga)}}`,
    `.harga .rp{${rule(g.rp)}}`,
    `.harga .satuan{${rule(g.satuan)}}`,
    g.garisHarga ? "" : `.harga:not(:first-child){border-top:0 !important;padding-top:0 !important;}`,
  ].join("\n    ");
}

export type LabelUnit = "pcs" | "dus";

export const LABEL_FIELDS: Array<{ key: Exclude<keyof LabelFields, "aktif">; label: string; hint?: string }> = [
  { key: "nama", label: "Nama barang" },
  { key: "merek", label: "Merek" },
  { key: "partNumber", label: "Part number" },
  { key: "kodePajak", label: "Kode pajak" },
  { key: "barcode", label: "Gambar barcode" },
  { key: "kodeBarcode", label: "Angka di bawah barcode", hint: "Ikut hilang kalau gambar barcode disembunyikan" },
  { key: "harga", label: "Harga jual" },
];

const FIELD_KEYS = ["aktif", ...LABEL_FIELDS.map((f) => f.key)] as Array<keyof LabelFields>;

export const FIELDS_DEFAULTS: LabelFields = { aktif: true, nama: true, merek: true, partNumber: true, kodePajak: true, barcode: true, kodeBarcode: true, harga: true };
export const LABEL_DEFAULTS: LabelOptions = { pcs: { ...FIELDS_DEFAULTS }, dus: { ...FIELDS_DEFAULTS }, ukuran: { ...SIZE_DEFAULTS }, gaya: cleanLabelGaya(undefined) };

/** Hanya nama + harga. */
export const FIELDS_NAMA_HARGA: LabelFields = { aktif: true, nama: true, merek: false, partNumber: false, kodePajak: false, barcode: false, kodeBarcode: false, harga: true };

function cleanFields(raw: unknown): LabelFields {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...FIELDS_DEFAULTS };
  for (const k of FIELD_KEYS) if (typeof src[k] === "boolean") out[k] = src[k] as boolean;
  return out;
}

/**
 * Isian yang tidak ada atau rusak dianggap tampil. Format lama (satu set isian + hargaAlt) dibaca juga:
 * isiannya dipakai untuk Pcs dan Dus, dengan harga Dus dari hargaAlt.
 */
export function cleanLabelOptions(raw: unknown): LabelOptions {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (src.pcs || src.dus) return { pcs: cleanFields(src.pcs), dus: cleanFields(src.dus), ukuran: cleanLabelSize(src.ukuran), gaya: cleanLabelGaya(src.gaya) };
  const pcs = cleanFields(src);
  const dus = { ...pcs, harga: typeof src.hargaAlt === "boolean" ? src.hargaAlt : pcs.harga };
  return { pcs, dus, ukuran: cleanLabelSize(src.ukuran), gaya: cleanLabelGaya(src.gaya) };
}

/** Apakah label ini punya isi untuk dicetak? */
export function labelAdaIsi(f: LabelFields) {
  return f.aktif && (f.nama || f.merek || f.partNumber || f.kodePajak || f.barcode || f.harga);
}
