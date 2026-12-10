import { NumberPager } from "@/components/shop/page-ui";
import { MarkWords } from "@/components/shop/shell";
import { hasAltUnit, rupiah } from "@/lib/shop/format";
import type { OpnameDraftEntry, OpnameHasil, OpnameItem, OpnameStatus, Product } from "@/lib/shop/types";

/** Warna sesuai permintaan: abu = belum dicek, hijau = sesuai, oranye = selisih, merah = fisik habis, biru = stok sistem 0, kuning = perlu cek ulang. */
export type OpnameTone = "gray" | "green" | "orange" | "red" | "blue" | "yellow" | "purple";

export const TONE: Record<OpnameTone, { badge: string; edge: string; panel: string; dot: string }> = {
  gray: { badge: "bg-slate-100 text-slate-700 ring-slate-200", edge: "border-l-slate-400", panel: "border-slate-200 bg-slate-50 text-slate-700", dot: "bg-slate-400" },
  green: { badge: "bg-emerald-100 text-emerald-800 ring-emerald-200", edge: "border-l-emerald-500", panel: "border-emerald-200 bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  orange: { badge: "bg-orange-100 text-orange-800 ring-orange-200", edge: "border-l-orange-500", panel: "border-orange-200 bg-orange-50 text-orange-800", dot: "bg-orange-500" },
  red: { badge: "bg-red-100 text-red-700 ring-red-200", edge: "border-l-red-500", panel: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500" },
  blue: { badge: "bg-sky-100 text-sky-800 ring-sky-200", edge: "border-l-sky-500", panel: "border-sky-200 bg-sky-50 text-sky-800", dot: "bg-sky-500" },
  yellow: { badge: "bg-yellow-100 text-yellow-800 ring-yellow-300", edge: "border-l-yellow-500", panel: "border-yellow-300 bg-yellow-50 text-yellow-800", dot: "bg-yellow-500" },
  purple: { badge: "bg-violet-100 text-violet-800 ring-violet-200", edge: "border-l-violet-500", panel: "border-violet-200 bg-violet-50 text-violet-800", dot: "bg-violet-500" },
};

type HargaItem = Pick<Product, "hargaJual" | "hargaJualAlt" | "satuan" | "satuanAlt" | "isiSatuanAlt">;

/** Harga jual untuk membantu pengecekan: per satuan dasar, plus harga satuan besar (mis. Dus) bila diisi. */
export function HargaJual({ item, variant = "bar", className = "" }: { item: HargaItem; variant?: "bar" | "cell"; className?: string }) {
  const rows = [{ harga: item.hargaJual, satuan: item.satuan || "Pcs" }];
  if (hasAltUnit(item.satuanAlt, item.isiSatuanAlt) && item.hargaJualAlt > 0) rows.push({ harga: item.hargaJualAlt, satuan: item.satuanAlt });
  const list = rows.map((r) => (
    <span key={r.satuan} className="num block whitespace-nowrap">
      {r.harga > 0 ? <b className="text-sm font-extrabold text-slate-900">{rupiah(r.harga)}</b> : <b className="text-sm font-extrabold text-slate-500">-</b>}
      {r.harga > 0 ? <span className="text-[11px] text-slate-500"> / {r.satuan}</span> : null}
    </span>
  ));
  if (variant === "cell") return <>{list}</>;
  return (
    <div className={`flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 ${className}`}>
      <span className="text-[11px] font-bold text-emerald-800">Harga Jual</span>
      <span className="text-right">{list}</span>
    </div>
  );
}

export const STATUS_LABEL: Record<OpnameStatus, string> = {
  BELUM_DICEK: "Belum Dicek",
  SUDAH_DICEK: "Sudah Dicek",
  PERLU_CEK_ULANG: "Perlu Cek Ulang",
};

export const HASIL_LABEL: Record<OpnameHasil, string> = {
  SESUAI: "Sesuai",
  SELISIH: "Ada Selisih",
  FISIK_HABIS: "Fisik Habis",
  STOK_SISTEM_0: "Stok Sistem 0",
};

export function hasilTone(hasil: OpnameHasil | null | undefined): OpnameTone {
  switch (hasil) {
    case "SESUAI": return "green";
    case "FISIK_HABIS": return "red";
    case "STOK_SISTEM_0": return "blue";
    case "SELISIH": return "orange";
    default: return "gray";
  }
}

export function statusTone(status: OpnameStatus): OpnameTone {
  if (status === "BELUM_DICEK") return "gray";
  if (status === "PERLU_CEK_ULANG") return "yellow";
  return "green";
}

/** Warna kartu/baris: mengikuti hasil bila sudah dicek dan masih berlaku. */
export function itemTone(item: Pick<OpnameItem, "statusCek" | "hasil">): OpnameTone {
  if (item.statusCek === "BELUM_DICEK") return "gray";
  if (item.statusCek === "PERLU_CEK_ULANG") return "yellow";
  return hasilTone(item.hasil);
}

/** Hasil pemeriksaan dari angka (sama persis dengan aturan di fungsi SQL shop_opname_save). */
export function hitungHasil(stokSistem: number, fisik: number): OpnameHasil {
  const selisih = fisik - stokSistem;
  if (selisih === 0) return "SESUAI";
  if (fisik === 0) return "FISIK_HABIS";
  if (stokSistem <= 0) return "STOK_SISTEM_0";
  return "SELISIH";
}

const pill = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ring-1 ring-inset";

export function StatusBadge({ status }: { status: OpnameStatus }) {
  const tone = TONE[statusTone(status)];
  return (
    <span className={`${pill} ${tone.badge}`}>
      <span className={`size-1.5 rounded-full ${tone.dot}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function HasilBadge({ hasil, stale }: { hasil: OpnameHasil | null; stale?: boolean }) {
  if (!hasil) return <span className="text-xs text-slate-400">-</span>;
  const tone = TONE[hasilTone(hasil)];
  return <span className={`${pill} ${tone.badge} ${stale ? "opacity-60" : ""}`}>{HASIL_LABEL[hasil]}</span>;
}

export function selisihText(value: number | null | undefined) {
  if (value == null) return "-";
  return value > 0 ? `+${value.toLocaleString("id-ID")}` : value.toLocaleString("id-ID");
}

export function selisihClass(value: number | null | undefined) {
  if (value == null || value === 0) return "text-slate-700";
  return value > 0 ? "text-sky-700" : "text-red-700";
}

/** Waktu pemeriksaan: tanggal dan jam (WITA, sama seperti cetakan lain di aplikasi). */
export function waktuText(iso: string | null | undefined) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const tanggal = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }).format(d);
  const jam = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(".", ":");
  return `${tanggal}, ${jam}`;
}

/** Pecahan dus seperti di Daftar Sparepart: "2 Dus + 3 Pcs". Kosong jika barang tidak punya satuan dus. */
export function dusText(item: Pick<Product, "satuan" | "satuanAlt" | "isiSatuanAlt">, stok: number) {
  if (!item.satuanAlt || item.isiSatuanAlt <= 0 || stok <= 0) return "";
  const dus = Math.floor(stok / item.isiSatuanAlt);
  const sisa = stok % item.isiSatuanAlt;
  return `${dus} ${item.satuanAlt}${sisa ? ` + ${sisa} ${item.satuan}` : ""}`;
}

/** Jumlah seperti di Daftar Sparepart: angka Pcs tebal, di bawahnya rincian "10 Dus + 3 Pcs" (biru). Tanpa rincian bila barang tidak punya Dus. */
export function QtyDus({
  item,
  value,
  signed = false,
  className = "",
  valueClass = "",
  showUnit = true,
}: {
  item: Pick<Product, "satuan" | "satuanAlt" | "isiSatuanAlt">;
  value: number;
  /** Untuk selisih: tampilkan tanda +/-. */
  signed?: boolean;
  className?: string;
  valueClass?: string;
  showUnit?: boolean;
}) {
  const abs = Math.abs(value);
  const dus = dusText(item, abs);
  const main = signed ? selisihText(value) : value.toLocaleString("id-ID");
  return (
    <span className={`inline-flex flex-col items-center leading-tight ${className}`}>
      <span className={`num whitespace-nowrap font-bold ${valueClass}`}>{main}{showUnit ? ` ${item.satuan || "Pcs"}` : ""}</span>
      {dus && abs >= Number(item.isiSatuanAlt) ? <span className="whitespace-nowrap text-[11px] font-medium text-blue-700">{signed && value < 0 ? "-" : ""}{dus}</span> : null}
    </span>
  );
}

/** Nama barang persis seperti di Daftar Sparepart: nama, (kode pajak), dan merek. */
export function ItemTitle({ item, q = "", className = "" }: { item: Pick<Product, "nama" | "kodePajak" | "merek">; q?: string; className?: string }) {
  return (
    <>
      <div className={`font-semibold leading-snug text-slate-900 ${className}`}>
        <MarkWords text={item.nama} q={q} />
      </div>
      {item.merek || item.kodePajak ? (
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {item.merek ? (
            <span className="inline-block rounded bg-blue-100 px-1.5 py-px text-[11px] font-bold text-blue-800">
              <MarkWords text={item.merek} q={q} />
            </span>
          ) : null}
          {item.kodePajak ? (
            <span className="inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[
              <MarkWords text={item.kodePajak} q={q} />
            ]</span>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Baris kecil "label: nilai" untuk part number, alt, dan kode pajak. */
export function MetaLine({ label, value, q = "", mono }: { label: string; value: string; q?: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 gap-1.5 text-xs leading-5">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className={`min-w-0 break-words font-semibold text-slate-800 ${mono ? "font-mono" : ""}`}>
        <MarkWords text={value || "-"} q={q} />
      </span>
    </div>
  );
}

/** Token unik untuk satu percobaan simpan (mencegah penyesuaian stok ganda). */
export function newToken() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* lanjut ke cadangan */
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export type OpnameFilterKey = "semua" | "belum" | "sudah" | "selisih" | "ulang" | "habis" | "sistem0" | "draft";

export const FILTER_OPTIONS: Array<{ key: OpnameFilterKey; label: string }> = [
  { key: "semua", label: "Semua Barang" },
  { key: "belum", label: "Belum Dicek" },
  { key: "sudah", label: "Sudah Dicek" },
  { key: "selisih", label: "Ada Selisih" },
  { key: "ulang", label: "Perlu Cek Ulang" },
  { key: "draft", label: "Sedang Dihitung" },
  { key: "habis", label: "Fisik Habis" },
  { key: "sistem0", label: "Stok Sistem 0" },
];

export function filterLabel(key: string) {
  return FILTER_OPTIONS.find((f) => f.key === key)?.label ?? "Semua Barang";
}

/** Penomoran halaman seragam: chip "Total ... : N" + « ‹ 1 2 3 › » (sama dengan halaman lain). */
export function Pager({ page, total, perPage, onPage, unit = "Data" }: { page: number; total: number; perPage: number; onPage: (page: number) => void; unit?: string }) {
  if (total <= 0) return null;
  return (
    <div className="mt-3">
      <NumberPager page={page} total={total} perPage={perPage} unit={unit} onPage={onPage} />
    </div>
  );
}

export function draftEntryText(entry: Pick<OpnameDraftEntry, "lokasi" | "qty" | "satuan">) {
  return `${entry.lokasi} ${entry.qty.toLocaleString("id-ID")} ${entry.satuan}`.trim();
}

/** Penanda barang yang sedang dihitung di beberapa lokasi (belum mengubah stok sistem). */
export function DraftTag({ item }: { item: Pick<OpnameItem, "draft" | "draftTotal" | "satuan"> }) {
  if (!item.draft?.length) return null;
  return (
    <div className="mt-1 rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] leading-4 text-violet-900">
      <b>Sedang Dihitung</b> · {item.draft.map(draftEntryText).join(", ")} · total {item.draftTotal.toLocaleString("id-ID")} {item.satuan}
    </div>
  );
}

/** Umur hitungan sementara dalam hari (null jika kurang dari 1 hari). */
export function umurHari(iso: string | null | undefined) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const days = Math.floor((Date.now() - t) / 86_400_000);
  return days >= 1 ? days : null;
}
