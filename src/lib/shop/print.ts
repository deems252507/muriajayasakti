import { diskonBaris } from "@/lib/shop/diskon-baris";
import { fakturLineNet, ketPengguna } from "./format";

const shop = {
  nama: "MURIA JAYA SAKTI",
  alamat: "Jl. Raja Alam RT.13 No.22",
  telepon: "0852-4717-7445",
  tagline: "INTEGRATED BUSINESS SYSTEM",
  logo: "",
  icon: "",
};

/** Hash singkat untuk penanda versi ikon (supaya browser mengambil ulang favicon saat logo diganti). */
function brandHash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Ganti favicon, ikon layar utama, dan manifest di tab yang sedang terbuka mengikuti logo toko. */
function refreshBrandIcons() {
  if (typeof document === "undefined") return;
  const href = `/brand/shop-icon?v=${brandHash(shop.icon || shop.logo || "bawaan")}`;
  for (const rel of ["icon", "shortcut icon", "apple-touch-icon"]) {
    const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>("link[rel]")).filter((link) => link.rel.toLowerCase() === rel);
    if (links.length === 0) {
      const link = document.createElement("link");
      link.rel = rel;
      link.href = href;
      document.head.appendChild(link);
    } else {
      for (const link of links) {
        link.removeAttribute("sizes");
        link.removeAttribute("type");
        link.href = href;
      }
    }
  }
}

export function setShopProfile(next: Partial<typeof shop>) {
  const before = `${shop.nama}|${shop.alamat}|${shop.telepon}|${shop.tagline}|${shop.logo}|${shop.icon}`;
  if (next.nama) shop.nama = next.nama;
  if (next.alamat != null) shop.alamat = next.alamat;
  if (next.telepon != null) shop.telepon = next.telepon;
  if (next.tagline != null) shop.tagline = next.tagline;
  if (next.logo != null) shop.logo = next.logo;
  if (next.icon != null) shop.icon = next.icon;
  const after = `${shop.nama}|${shop.alamat}|${shop.telepon}|${shop.tagline}|${shop.logo}|${shop.icon}`;
  if (before === after) return;
  if (typeof document !== "undefined") document.title = shop.nama;
  refreshBrandIcons();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("mjs-shop", { detail: { ...shop } }));
}

/** Pengguna yang sedang login; namanya dicantumkan di kaki setiap cetakan ("Dicetak oleh"). */
const printer = { name: "", role: "" };
export function setPrintUser(user: { name?: string; username?: string; role?: string } | null) {
  printer.name = user?.name || user?.username || "";
  printer.role = user?.role || "";
}

export function shopBrand() {
  return shop;
}

function esc(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Keterangan barang di bawah nama: kode pajak, part number, part number alt, merek (dari nama kolom mana pun). */
function rinci(o: object, lewati: string[] = []) {
  const r = o as Record<string, unknown>;
  const isi = [["KDP", r.kode_pajak || r.kodePajak], ["PN", r.part_number || r.partNumber], ["PNA", r.pn_alt || r.part_numbers_alt || r.partNumbersAlt], ["MRK", r.merek]]
    .filter(([k, v]) => v && !lewati.includes(String(k))).map(([k, v]) => `${k}: ${esc(v)}`);
  return isi.length ? `<br><span style="font-size:9px;color:#374151">${isi.join(" · ")}</span>` : "";
}

export const CAP_DRAF = `<div style="position:fixed;top:40%;left:0;right:0;text-align:center;transform:rotate(-24deg);font-size:150px;font-weight:900;letter-spacing:12px;color:#000;opacity:.12;pointer-events:none;z-index:99;-webkit-print-color-adjust:exact;print-color-adjust:exact">DRAF</div>`;

export function openPrint(title: string, inner: string, landscape = false, resmi = false) {
  openModernPrint(title, inner, landscape, resmi);
}

const ikon = (isi: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${isi}</svg>`;

/** Kop bergambar untuk Daftar Harga dan Riwayat Transaksi. Alamat, telepon, dan slogan diambil dari profil toko (database). */
function kopResmi(logo: string) {
  const mobil = typeof location !== "undefined" ? `${location.origin}/brand/kop-mobil.webp` : "";
  return `<header class="kop">
    <svg class="lengkung" viewBox="0 0 200 110" preserveAspectRatio="none"><path fill="#0b2a66" d="M0 0H190C100 8 30 40 0 105Z"/><path fill="#f5b50a" d="M0 0H130C66 12 24 42 0 80Z"/><path fill="#fff" d="M0 0H105C54 12 20 36 0 66Z"/></svg>
    ${logo ? `<img class="kop-logo" src="${esc(logo)}" alt="" onerror="this.style.display='none'">` : ""}
    <div class="kop-teks"><h1>${esc(shop.nama)}</h1>${shop.tagline ? `<p class="slogan">${esc(shop.tagline)}</p>` : ""}
      ${shop.alamat ? `<p>${ikon('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.800 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>')}${esc(shop.alamat)}</p>` : ""}
      ${shop.telepon ? `<p>${ikon('<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>')}${esc(shop.telepon)}</p>` : ""}</div>
    <img class="kop-mobil" src="${esc(mobil)}" alt="" onerror="this.style.display='none'">
  </header>`;
}

// a, b, ... z, aa, ab, ... untuk barang di dalam satu nota
const huruf = (i: number): string => (i < 26 ? "" : huruf(Math.floor(i / 26) - 1)) + String.fromCharCode(97 + (i % 26));

/** "2026-12-21" menjadi "21 Des 2026". Teks lain dikembalikan apa adanya. */
const tglSingkat = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("id-ID", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })
    : iso;

function tglPeriode(start: string, end: string, awal = "Awal", akhir = "Sekarang") {
  if (start && start === end) return tglSingkat(start);
  // Bulan dan tahun sama: cukup "1–21 Des 2026".
  if (start && end && start < end && start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))}–${tglSingkat(end)}`;
  return `${start ? tglSingkat(start) : awal} s/d ${end ? tglSingkat(end) : akhir}`;
}

/** Tabel bergaris biru yang sama di semua kertas A4 desain baru. */
const GAYA_TABEL = `<style>table, table.grid { font-size: 12px; border-collapse: collapse; } table th, table th:first-child, table th:last-child { border: 1px solid #0b2a66; border-radius: 0; background: #0b2a66; font-size: 10.5px; } table td { border: 1px solid #a9c4e8; padding: 5px 7px; font-weight: 600; } .mini th, .mini th:first-child, .mini th:last-child { background: #0b2a66; color: #fff; }</style>`;

function kakiResmi(judul: string) {
  // Ucapan terima kasih hanya untuk dokumen yang dilihat pelanggan atau pemasok.
  const retur = judul.startsWith("Retur Pembelian");
  if (!retur && judul !== "Laporan Piutang") return "";
  return `<footer class="kaki"><p>${ikon('<circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/>')}<span>${retur ? "Mohon retur ini diperiksa dan diproses." : "Mohon pembayaran disesuaikan dengan nota di atas."}</span></p>
    <p>${ikon('<path d="M12 21C5 16 3 12.500 3 9a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3.500-2 7-9 12z"/>')}<span>${retur ? "Terima kasih atas kerja samanya." : "Terima kasih telah mempercayakan kebutuhan sparepart Anda kepada kami."}</span></p>
    <div><b>${esc(shop.nama)}</b><i>Mitra terpercaya untuk kebutuhan otomotif Anda</i></div></footer>`;
}

const GAYA_RESMI = `
  @page { margin: 8mm 8mm 11mm; @bottom-center { content: "Halaman " counter(page) " dari " counter(pages); font: 600 9px "Segoe UI", Arial, sans-serif; color: #0b2a66; } }
  .lembar { display: flex; flex-direction: column; min-height: calc(100vh - 2px); }
  .lembar > * { flex-shrink: 0; }
  .kaki { margin-top: auto !important; }
  .kop { position: relative; display: flex; align-items: center; height: 34mm; overflow: hidden; }
  .lengkung { position: absolute; left: 0; top: 0; width: 34mm; height: 22mm; }
  .kop-logo { position: relative; width: 36mm; height: 27mm; object-fit: contain; margin-left: 4mm; flex: none; }
  .kop-teks { border-left: 2px solid #0b2a66; padding-left: 5mm; margin-left: 4mm; flex: 1; min-width: 0; }
  .kop-teks h1 { margin: 0; font-size: 27px; line-height: 1.15; font-weight: 800; color: #0b2a66; }
  .kop-teks p { margin: 2px 0 0; font-size: 11px; font-weight: 600; color: #111827; }
  .kop-teks .slogan { font-size: 13px; font-style: italic; border-bottom: 2px solid #f5b50a; padding-bottom: 3px; margin-bottom: 3px; }
  .kop-teks svg { width: 12px; height: 12px; margin-right: 5px; vertical-align: -2px; color: #0b2a66; }
  .kop-mobil { height: 34mm; max-width: 58mm; object-fit: contain; flex: none; }
  .judul { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 6px 0; padding: 7px 14px; border-radius: 9px; background: #0b2a66; color: #fff; break-after: avoid; }
  .judul h2 { margin: 0; color: #fff; font-size: 18px; letter-spacing: .03em; }
  .judul span { border-left: 2px solid #fff; padding-left: 14px; font-size: 11.5px; font-weight: 700; }
  .kaki { display: flex; align-items: stretch; gap: 10px; margin-top: 8px; border-bottom: 4px solid #f5b50a; break-inside: avoid; }
  .kaki p { flex: 1; display: flex; align-items: center; gap: 8px; margin: 0; font-size: 9.5px; font-weight: 600; }
  .kaki svg { width: 22px; height: 22px; flex: none; color: #0b2a66; }
  .kaki div { background: #0b2a66; color: #fff; padding: 8px 14px; border-radius: 28px 0 0 0; text-align: center; }
  .kaki b { display: block; font-size: 14px; } .kaki i { font-size: 9px; }
  .dicetak { margin: 4px 0 0; text-align: right; font-size: 8px; color: #6b7280; }
`;

/**
 * Lembar cetak berupa iframe tersembunyi di halaman yang sama (bukan jendela baru), jadi tidak kena pemblokir popup.
 * Judulnya dipakai sebagai nama file saat "Simpan sebagai PDF".
 */
function lembarCetak(lebar: number) {
  document.getElementById("lembar-cetak")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "lembar-cetak";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${lebar}px;height:800px;border:0;`;
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) throw new Error("Lembar cetak tidak bisa dibuat. Muat ulang aplikasi lalu coba lagi.");
  return win;
}

function bukaDialogCetak(win: Window, title: string) {
  const judulAsal = document.title;
  document.title = title;
  win.focus();
  win.print();
  setTimeout(() => { document.title = judulAsal; }, 1000);
}

let modeLihat = false;
type OpsiUkuran = { kunci: string; melebar?: boolean };
let pakaiUkuran: OpsiUkuran | null = null;
let sesudahTulis: (() => void) | null = null;

/** Lebar dan tinggi area cetak A4 (margin 8mm, bawah 11mm) dalam piksel layar. */
const A4_LEBAR = 733;
const A4_TINGGI = 1050;
/** Sama, untuk kertas melebar (landscape). */
const A4_LEBAR_MELEBAR = 1062;
const A4_TINGGI_MELEBAR = 722;

/** Tombol A− / A+ di pratinjau. Ukuran dibaca CSS lewat var(--s) dan diingat di komputer ini. */
function aturUkuran(frame: HTMLIFrameElement, tombol: HTMLElement, { kunci, melebar }: OpsiUkuran) {
  const tinggi = melebar ? A4_TINGGI_MELEBAR : A4_TINGGI;
  let persen = 100;
  try { persen = Math.min(160, Math.max(60, Number(localStorage.getItem(kunci)) || 100)); } catch { /* penyimpanan diblokir */ }
  const angka = document.createElement("b");
  angka.style.cssText = "min-width:48px;text-align:center;";
  const buat = (teks: string, label: string, langkah: number) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = teks;
    b.setAttribute("aria-label", label);
    b.style.cssText = "height:40px;min-width:48px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#111827;font-weight:700;cursor:pointer;";
    b.onclick = () => {
      persen = Math.min(160, Math.max(60, persen + langkah));
      try { localStorage.setItem(kunci, String(persen)); } catch { /* tetap dipakai untuk kali ini */ }
      terapkan();
    };
    return b;
  };
  const kecil = buat("A−", "Kecilkan tulisan", -10);
  const besar = buat("A+", "Besarkan tulisan", 10);
  const terapkan = () => {
    angka.textContent = `${persen}%`;
    kecil.disabled = persen <= 60;
    besar.disabled = persen >= 160;
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.documentElement.style.setProperty("--s", String(persen / 100));
    frame.style.height = `${tinggi}px`;
    frame.style.height = `${Math.max(tinggi, doc.documentElement.scrollHeight)}px`;
  };
  const grup = document.createElement("div");
  grup.style.cssText = "display:flex;align-items:center;gap:4px;";
  grup.append("Ukuran tulisan", kecil, angka, besar);
  tombol.prepend(grup);
  sesudahTulis = () => {
    terapkan();
    // Diukur lagi setelah gambar kop selesai dimuat.
    frame.contentWindow?.addEventListener("load", terapkan);
    setTimeout(terapkan, 600);
  };
}

/** Jalankan fungsi cetak sebagai pratinjau di layar: dialog cetak baru dibuka kalau tombolnya diklik. */
export function lihatDulu(cetak: () => void, ukuran: OpsiUkuran | null = null) {
  modeLihat = true;
  pakaiUkuran = ukuran;
  try { cetak(); sesudahTulis?.(); } finally { modeLihat = false; pakaiUkuran = null; sesudahTulis = null; }
}

function lembarLihat(title: string) {
  document.getElementById("lihat-faktur")?.remove();
  const latar = document.createElement("div");
  latar.id = "lihat-faktur";
  latar.setAttribute("role", "dialog");
  latar.setAttribute("aria-label", title);
  latar.style.cssText = "position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;background:#e5e7eb;padding-top:env(safe-area-inset-top,0px);";
  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;background:#fff;border-bottom:1px solid #d1d5db;";
  const judul = document.createElement("div");
  const nama = document.createElement("b");
  nama.textContent = title;
  const petunjuk = document.createElement("div");
  petunjuk.textContent = "Untuk mengunduh, pilih tujuan Save as PDF / Simpan sebagai PDF.";
  petunjuk.style.cssText = "font-size:12px;color:#4b5563;";
  judul.append(nama, petunjuk);
  const tombol = document.createElement("div");
  tombol.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;";
  const cetak = document.createElement("button");
  cetak.type = "button";
  cetak.textContent = "Cetak / Unduh PDF";
  cetak.style.cssText = "height:40px;padding:0 16px;border:0;border-radius:8px;background:#1d4ed8;color:#fff;font-weight:700;cursor:pointer;";
  const tutup = document.createElement("button");
  tutup.type = "button";
  tutup.textContent = "Tutup";
  tutup.style.cssText = "height:40px;padding:0 16px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#111827;font-weight:700;cursor:pointer;";
  tombol.append(cetak, tutup);
  bar.append(judul, tombol);
  const area = document.createElement("div");
  area.style.cssText = "flex:1;min-height:0;overflow:auto;padding:16px;";
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.style.cssText = "display:block;margin:0 auto;width:100%;min-width:760px;max-width:860px;height:100%;border:0;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.18);";
  if (pakaiUkuran) {
    // Selebar kertas A4 asli, supaya pindah barisnya sama dengan hasil cetak.
    frame.style.width = frame.style.minWidth = frame.style.maxWidth = `${pakaiUkuran.melebar ? A4_LEBAR_MELEBAR : A4_LEBAR}px`;
    aturUkuran(frame, tombol, pakaiUkuran);
  }
  area.appendChild(frame);
  latar.append(bar, area);
  document.body.appendChild(latar);
  const win = frame.contentWindow;
  if (!win) throw new Error("Pratinjau tidak bisa dibuat. Muat ulang aplikasi lalu coba lagi.");
  cetak.onclick = () => bukaDialogCetak(win, title);
  tutup.onclick = () => latar.remove();
  return win;
}

/** Cetak bergaya modern: kop berlogo, tabel header navy, baris bergaris tipis, kotak total. */
export function openModernPrint(title: string, inner: string, landscape = false, resmi: boolean | "faktur" = false) {
  const lihat = modeLihat;
  const win = lihat ? lembarLihat(title) : lembarCetak(1100);
  const logo = shop.logo || (typeof location !== "undefined" ? `${location.origin}/brand/logo.png` : "");
  win.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { ${resmi ? "" : `size: ${landscape ? "A4 landscape" : "A4"}; `}margin: 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 11px; color: #1f2937; margin: 0; line-height: 1.4; }
  .top { display: flex; flex-direction: row; align-items: center; justify-content: center; text-align: center; gap: 14px; padding: 0 0 12px; border-bottom: 3px solid #0f2a4a; position: relative; }
  .top::after { content: ""; position: absolute; left: 50%; transform: translateX(-50%); bottom: -6px; width: 90px; height: 3px; background: #f59e0b; }
  .top img { width: 56px; height: 56px; object-fit: contain; border-radius: 10px; flex: none; }
  .top h1 { margin: 0; font-size: 20px; letter-spacing: .06em; color: #0f2a4a; }
  .top p { margin: 0; font-size: 11px; color: #4b5563; }
  .doc-title { display: flex; justify-content: flex-start; text-align: left; margin: 16px 0 10px; }
  .doc-title h2 { margin: 0; font-size: 13px; font-weight: 800; color: #0f2a4a; letter-spacing: .02em; }
  .doc-title p { margin: 2px 0 0; color: #4b5563; font-size: 10px; }
  .cards { display: grid; grid-template-columns: 1.4fr 1fr; gap: 12px; margin-bottom: 14px; }
  .card { border: 1px solid #e5e7eb; background: #f8fafc; border-radius: 10px; padding: 10px 12px; }
  .card p { margin: 2px 0 0; color: #4b5563; font-size: 10.5px; }
  .lbl { display: block; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: #4b5563; margin-bottom: 3px; }
  .big { font-size: 14px; color: #111827; }
  .meta > div { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; border-bottom: 1px dashed #d1d5db; }
  .meta > div:last-child { border-bottom: 0; }
  .meta span { color: #6b7280; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
  .stats div { border: 1px solid #e5e7eb; background: #f8fafc; border-radius: 10px; padding: 9px 12px; }
  .stats span { display: block; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: #6b7280; }
  .stats b { display: block; font-size: 16px; color: #0f2a4a; margin-top: 2px; }
  table.grid { width: 100%; border-collapse: separate; border-spacing: 0; }
  table th { background: #0f2a4a; color: #fff; text-align: left; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; padding: 8px 9px; }
  table th:first-child { border-top-left-radius: 8px; }
  table th:last-child { border-top-right-radius: 8px; }
  table td { padding: 8px 9px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  table tbody tr:nth-child(even) td { background: #fafafa; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; } .b { font-weight: 700; }
  .mono { font-family: Consolas, "SFMono-Regular", Menlo, monospace; font-size: 10.5px; font-weight: 600; }
  .muted { color: #6b7280; }
  .sub { display: block; margin-top: 2px; font-size: 10px; color: #374151; }
  .chip { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 99px; background: #dbeafe; color: #1e40af; font-size: 9px; font-weight: 700; vertical-align: middle; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; margin-top: 6px; }
  h2 { margin: 0; font-size: 20px; font-weight: 800; color: #0f2a4a; letter-spacing: -.01em; }
  h3 { margin: 18px 0 6px; padding-left: 9px; border-left: 4px solid #f59e0b; font-size: 12.5px; color: #0f2a4a; }
  .center { text-align: center; } .right { text-align: right; white-space: nowrap; } .bold { font-weight: 700; }
  .info { display: flex; justify-content: space-between; gap: 16px; border: 1px solid #e5e7eb; background: #f8fafc; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
  .info p { margin: 2px 0; }
  .sum { border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; margin-bottom: 14px; }
  .sum div { display: flex; justify-content: space-between; gap: 12px; padding: 6px 12px; border-bottom: 1px dashed #e5e7eb; }
  .sum .total { background: #0f2a4a; color: #fff; font-weight: 800; font-size: 13px; border: 0; padding: 9px 12px; }
  .invoice-head td { background: #e8eef7 !important; color: #0f2a4a; font-weight: 700; }
  .invoice-total td { background: #f1f5f9 !important; font-weight: 700; }
  .cash { color: #15803d; font-weight: 700; } .bon { color: #b91c1c; font-weight: 700; } .pos { color: #15803d; } .neg { color: #b91c1c; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .stats > div { border: 1px solid #e5e7eb; background: #f8fafc; border-radius: 10px; padding: 9px 12px; }
  .stats small { display: block; color: #6b7280; font-size: 9px; margin-top: 2px; }
  tfoot td { background: #0f2a4a; color: #fff; font-weight: 800; padding: 8px 9px; }
  .cust { margin-bottom: 18px; border-left: 4px solid #b91c1c; padding-left: 12px; }
  .cust-head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f2a4a; padding-bottom: 5px; margin-bottom: 8px; }
  .cust-head h3 { margin: 0; padding: 0; border: 0; font-size: 14px; }
  .nota { border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 9px; overflow: hidden; break-inside: avoid; }
  .nota-head { display: flex; justify-content: space-between; gap: 12px; padding: 8px 10px; background: #f8fafc; border-bottom: 1px solid #e5e7eb; font-size: 10px; }
  table.mini { margin: 0; font-size: 9.5px; }
  table.mini th { background: #f1f5f9; color: #475569; padding: 5px 9px; font-size: 9px; }
  table.mini td { padding: 5px 9px; }
  table.mini th:first-child, table.mini th:last-child { border-radius: 0; }
  tr.grp td { background: #e8eef7 !important; color: #0f2a4a; font-size: 10.5px; padding: 7px 9px; }
  tr.grp .dot { margin: 0 7px; color: #94a3b8; }
  tr.sumrow td { background: #f1f5f9 !important; font-weight: 700; }
  .bottom { display: flex; justify-content: space-between; gap: 18px; margin-top: 14px; align-items: flex-start; }
  .notes { flex: 1; } .notes p { margin: 2px 0 0; color: #374151; }
  .totals { width: 270px; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; }
  .trow { display: flex; justify-content: space-between; padding: 7px 12px; }
  .trow.grand { background: #0f2a4a; color: #fff; font-size: 14px; font-weight: 800; padding: 10px 12px; }
  .sign { display: flex; justify-content: space-between; gap: 40px; margin-top: 44px; padding: 0 30px; }
  .sign > div { width: 190px; text-align: center; }
  .sign p { margin: 0; color: #4b5563; }
  .sign i { display: block; margin-top: 52px; border-top: 1px solid #111827; }
  .foot { margin-top: 26px; padding-top: 8px; border-top: 1px solid #d1d5db; text-align: center; font-size: 10px; font-weight: 600; color: #374151; }
  @media print { thead { display: table-header-group; } tr { break-inside: avoid; } .sign, .bottom { break-inside: avoid; } }
</style>${resmi ? `<style>${GAYA_RESMI}</style>` : ""}</head><body>
  ${resmi ? `<div class="lembar">` : ""}
  ${resmi ? kopResmi(logo) : `<div class="top">${logo ? `<img src="${esc(logo)}" alt="" onerror="this.style.display='none'">` : ""}<div><h1>${esc(shop.nama)}</h1><p>${esc([shop.alamat, shop.telepon].filter(Boolean).join(" | "))}</p></div></div>`}
  ${inner}
  ${resmi ? `${resmi === "faktur" ? `<footer class="pita">Bersama MJS, Solusi Kebutuhan Sparepart Mobil Anda</footer>` : kakiResmi(title)}<p class="dicetak">Dicetak pada ${esc(new Date().toLocaleString("id-ID", { timeZone: "Asia/Makassar" }))}${printer.name ? ` oleh <b>${esc(printer.name)}</b>${printer.role ? ` (${esc(printer.role)})` : ""}` : ""} · ${esc(shop.nama)}</p>` : `<div class="foot">Dicetak pada ${esc(new Date().toLocaleString("id-ID", { timeZone: "Asia/Makassar" }))}${printer.name ? ` oleh <b>${esc(printer.name)}</b>${printer.role ? ` (${esc(printer.role)})` : ""}` : ""} · ${esc(shop.nama)}</div>`}
  ${resmi ? "</div>" : ""}
</body></html>`);
  win.document.close();
  if (lihat) return;
  // Tunggu logo selesai dimuat (maks. 1,5 detik) sebelum dialog cetak dibuka.
  let done = false;
  const go = () => { if (done) return; done = true; bukaDialogCetak(win, title); };
  win.addEventListener("load", () => setTimeout(go, 250));
  setTimeout(go, resmi ? 4000 : 1500);
}

export type TaxLine = Record<string, unknown>;

export function printTaxNotes(rows: TaxLine[], start: string, end: string, onlyNomor?: string) {
  const source = onlyNomor ? rows.filter((row) => String(row.nomor) === onlyNomor) : rows;
  if (!source.length) throw new Error("Tidak ada data pajak untuk dicetak.");
  const groups = new Map<string, TaxLine[]>();
  for (const row of source) {
    const key = String(row.nomor || "-");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  let body = "";
  let noNota = 0;
  let dpp = 0;
  let ppn = 0;
  let bruto = 0;
  for (const [nomor, items] of groups) {
    const first = items[0];
    const status = String(first.status_bayar) === "Bon" ? "BON" : "LUNAS";
    body += `<tr class="invoice-head"><td class="center">${++noNota}</td><td colspan="8">NOTA ${esc(nomor)}<span style="margin-left:12px">${esc(first.tanggal ? new Date(String(first.tanggal)).toLocaleString("id-ID") : "")}</span><span style="margin-left:12px">${esc(first.pelanggan || "Umum")}</span><span class="${status === "LUNAS" ? "cash" : "bon"}" style="margin-left:12px">${status}</span></td></tr>`;
    let gdpp = 0;
    let gppn = 0;
    let gbruto = 0;
    for (const [index, item] of items.entries()) {
      const total = Number(item.harga_satuan) * Number(item.jumlah);
      gdpp += Number(item.dpp);
      gppn += Number(item.nilai_pajak);
      gbruto += total;
      body += `<tr><td class="center">${huruf(index)}</td><td>${esc(item.nama)}${rinci(item, ["PN", "KDP"])}</td><td>${esc(item.part_number || "-")}</td><td class="center">${esc(item.kode_pajak || "-")}</td><td class="center">${esc(item.jumlah)} ${esc(item.satuan || "")}</td><td class="right">${money(item.dpp)}</td><td class="center">${esc(item.persentase)}%</td><td class="right">${money(item.nilai_pajak)}</td><td class="right bold">${money(total)}</td></tr>`;
    }
    dpp += gdpp;
    ppn += gppn;
    bruto += gbruto;
    body += `<tr class="invoice-total"><td colspan="5" class="right">TOTAL NOTA ${esc(nomor)}</td><td class="right">${money(gdpp)}</td><td class="center">—</td><td class="right">${money(gppn)}</td><td class="right">${money(gbruto)}</td></tr>`;
  }
  openPrint(
    onlyNomor ? `Nota Pajak ${onlyNomor}` : "Laporan Pajak Internal",
    `<style>table { font-size: 12px; border-collapse: collapse; } table th, table th:first-child, table th:last-child { border: 1px solid #0b2a66; border-radius: 0; background: #0b2a66; font-size: 10.5px; } table td { border: 1px solid #a9c4e8; padding: 5px 7px; font-weight: 600; } .stats b { font-size: 17px; }</style>
    <div class="judul"><h2>LAPORAN PAJAK INTERNAL</h2><span>Periode: ${esc(tglPeriode(start, end, "-", "-"))}</span></div>
    <div class="stats">
      <div><span>TOTAL NOTA</span><b>${groups.size}</b></div>
      <div><span>TOTAL DPP</span><b>${money(dpp)}</b></div>
      <div><span>TOTAL PPN INTERNAL</span><b>${money(ppn)}</b></div>
      <div><span>TOTAL PENJUALAN</span><b>${money(bruto)}</b></div>
    </div>
    <table><thead><tr><th>No</th><th>Barang</th><th>PN</th><th>KDP</th><th>Qty</th><th>DPP</th><th>PPN</th><th>Nilai PPN</th><th>Total</th></tr></thead><tbody>${body}</tbody></table>
    <p class="foot">DPP + Nilai PPN = Total Barang</p>`,
    true,
    true,
  );
}

export function printShiftReport(input: {
  shift: string;
  kasir: string;
  status: string;
  mulai: string;
  selesai: string;
  kasAwal: number;
  penjualanTunai: number;
  uangMasuk: number;
  uangKeluar: number;
  transfer: number;
  bon: number;
  kasAkhir: number;
  closedBy?: string;
  invoices: Array<Record<string, unknown>>;
  moves: Array<Record<string, unknown>>;
  returs: Array<Record<string, unknown>>;
}) {
  const money = (value: number) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const jam = (value: unknown) => {
    if (!value) return "-";
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  };
  const num = (value: unknown) => Number(value || 0).toLocaleString("id-ID");
  const tunaiRows = input.invoices.filter((inv) => inv.metode_bayar === "Tunai" || inv.metode_bayar === "Split");
  const tfRows = input.invoices.filter((inv) => inv.metode_bayar === "Transfer" || inv.metode_bayar === "Split");
  const masukRows = input.moves.filter((move) => move.jenis === "MASUK");
  const keluarRows = input.moves.filter((move) => move.jenis === "KELUAR");
  const totalJual = input.invoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0);
  const kosong = (cols: number, text: string) => `<tr><td colspan="${cols}" class="center" style="color:#999">${text}</td></tr>`;
  const cashRows = tunaiRows.map((inv, i) => `<tr><td class="center">${i + 1}</td><td>${esc(jam(inv.tanggal))}</td><td>${esc(inv.nomor)}</td><td class="right">${num(inv.total)}</td><td class="right">${num(inv.bayar_tunai)}</td><td class="right">${num(inv.kembalian)}</td></tr>`).join("") || kosong(6, "Tidak ada transaksi tunai");
  const bankRows = tfRows.map((inv, i) => `<tr><td class="center">${i + 1}</td><td>${esc(jam(inv.tanggal))}</td><td>${esc(inv.nomor)}</td><td>${esc(inv.metode_bayar || "Transfer")}</td><td class="right">${esc(inv.bank_transfer || "-")}</td><td class="right">${num(inv.metode_bayar === "Split" ? inv.transfer_amount : inv.total)}</td></tr>`).join("") || kosong(6, "Tidak ada transaksi transfer");
  const inRows = masukRows.map((move, i) => `<tr><td class="center">${i + 1}</td><td>${esc(jam(move.tanggal))}</td><td>${esc(move.keterangan || "-")}</td><td class="right">${num(move.jumlah)}</td></tr>`).join("") || kosong(4, "Tidak ada tambahan modal");
  const outRows = keluarRows.map((move, i) => `<tr><td class="center">${i + 1}</td><td>${esc(jam(move.tanggal))}</td><td>${esc(move.keterangan || "-")}</td><td class="right">${num(move.jumlah)}</td></tr>`).join("") || kosong(4, "Tidak ada pengeluaran");
  const returRows = input.returs.map((retur, i) => {
    const net = Number(retur.net_amount || 0);
    const text = net > 0 ? `(Refund) ${money(net)}` : net < 0 ? `(Tambah) ${money(Math.abs(net))}` : money(0);
    return `<tr><td class="center">${i + 1}</td><td>${esc(jam(retur.tanggal))}</td><td>${esc(retur.id)}</td><td>${esc(retur.pelanggan || "Umum")}</td><td class="right">${esc(text)}</td></tr>`;
  }).join("") || kosong(5, "Tidak ada retur barang");
  openPrint(
    `Laporan Kas ${input.shift}`,
    `${GAYA_TABEL}
    <div class="judul"><h2>LAPORAN KAS KASIR (SHIFT)</h2><span>${esc(input.shift)}</span></div>
    <div class="info">
      <div>
        <p><b>Shift:</b> ${esc(input.shift)}</p>
        <p><b>Kasir:</b> ${esc(input.kasir)}</p>
        <p><b>Mulai:</b> ${esc(input.mulai)} • <b>Kasir Mulai:</b> ${esc(input.kasir)}</p>
        <p><b>Selesai:</b> ${esc(input.selesai || "-")} • <b>Kasir Selesai:</b> ${esc(input.closedBy || input.kasir)}</p>
      </div>
      <div style="text-align:right"><p><b>Status:</b> ${esc(input.status)}</p><p><b>Tgl Cetak:</b> ${esc(new Date().toLocaleString("id-ID"))}</p>${printer.name ? `<p><b>Dicetak oleh:</b> ${esc(printer.name)}${printer.role ? ` (${esc(printer.role)})` : ""}</p>` : ""}</div>
    </div>
    <div class="sum">
      <div><span>Kas Awal (Modal Awal Shift)</span><b>${money(input.kasAwal)}</b></div>
      <div><span>Penjualan Cash (nilai barang)</span><span>${money(input.penjualanTunai)}</span></div>
      <div><span>Total Uang Masuk Laci</span><span>${money(input.uangMasuk)}</span></div>
      <div><span>Total Uang Keluar Laci</span><span>(${money(input.uangKeluar)})</span></div>
      <div><span>Total Penjualan Transfer Bersih</span><span>${money(input.transfer)}</span></div>
      <div><span>Total Bon / Piutang</span><span>${money(input.bon)}</span></div>
      <div><span>Total Penjualan Keseluruhan</span><span>${money(totalJual)}</span></div>
      <div class="total"><span>SISA KAS FISIK DI LACI</span><span>${money(input.kasAkhir)}</span></div>
    </div>
    <h3>1. Rincian Pemasukan Kas (Tunai)</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Invoice</th><th class="right">Total Belanja</th><th class="right">Uang Diterima</th><th class="right">Kembalian</th></tr></thead><tbody>${cashRows}</tbody></table>
    <h3>2. Rincian Penjualan Transfer / QRIS</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Invoice</th><th>Metode</th><th>Bank / Rekening</th><th class="right">Nominal Transfer</th></tr></thead><tbody>${bankRows}</tbody></table>
    <h3>3. Uang Masuk Tambahan — untuk apa</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${inRows}</tbody></table>
    <h3>4. Uang Keluar — untuk apa</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${outRows}</tbody></table>
    <h3>5. Rincian Retur & Tukar Barang</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>No Retur</th><th>Pelanggan</th><th class="right">Selisih</th></tr></thead><tbody>${returRows}</tbody></table>
    <p class="foot">Gunakan tutup shift untuk menyimpan arsip laporan ini.</p>`,
    false,
    true,
  );
}

function money(value: unknown) {
  return `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
}

function whenText(value: unknown) {
  if (!value) return "-";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("id-ID");
}

function asList(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function openSlip(title: string, body: string, plain = false) {
  const win = lembarCetak(420);
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; color: #111; font-family: "Segoe UI", Arial, sans-serif; font-size: 12px; line-height: 1.35; }
  .shop { text-align: center; }
  .brand { font-size: 15px; font-weight: 800; letter-spacing: .04em; }
  .sub { margin-top: 2px; font-size: 10px; font-weight: 700; letter-spacing: .06em; }
  .addr { margin-top: 4px; font-size: 11px; }
  .meta { margin-top: 2px; font-size: 10px; line-height: 1.35; }
  .rule { border: 0; border-top: 1px dashed #222; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 1px 0; }
  td:last-child { text-align: right; white-space: nowrap; }
  .item { margin: 0 0 7px; }
  .name { font-weight: 700; }
  .cat { margin-top: 1px; font-size: 11px; font-style: italic; }
  .line { display: flex; justify-content: space-between; gap: 8px; }
  .strong { font-weight: 800; font-size: 14px; }
  .bon { margin-top: 4px; border: 1.5px solid #8f2d2d; color: #8f2d2d; text-align: center; font-weight: 800; padding: 6px; }
  .copy { text-align: center; font-size: 10px; font-weight: 800; letter-spacing: .08em; margin-top: 6px; }
  .paid { margin-top: 4px; border: 1.5px solid #166534; color: #166534; text-align: center; font-weight: 800; padding: 6px; }
  .note { font-size: 10px; color: #444; margin-top: 4px; }
  .by { text-align: center; font-size: 10px; margin-top: 8px; color: #333; }
  .thanks { text-align: center; margin: 8px 0 0; font-size: 11px; }
</style></head><body>
  <div class="shop"><div class="brand">${esc(shop.nama)}</div>${plain || !shop.tagline ? "" : `<div class="sub">${esc(shop.tagline)}</div>`}<div class="addr">${esc(shop.alamat)}${shop.telepon ? `<br>${esc(shop.telepon)}` : ""}</div></div>
  <hr class="rule">${body}${plain ? "" : `<p class="thanks">Terima kasih</p>`}
</body></html>`);
  win.document.close();
  setTimeout(() => bukaDialogCetak(win, title), 300);
}

function slipRow(label: string, value: string, strong = false) {
  return `<tr><td>${esc(label)}</td><td class="${strong ? "strong" : ""}">${esc(value)}</td></tr>`;
}

function itemIdentity(line: { merek?: string; partNumber?: string; partNumbersAlt?: string }) {
  const bits = [
    line.merek ? `MRK: ${esc(line.merek)}` : "",
    line.partNumber ? `PN: ${esc(line.partNumber)}` : "",
    line.partNumbersAlt ? `PNA: ${esc(line.partNumbersAlt)}` : "",
  ].filter(Boolean);
  return bits.length ? `<div class="meta">${bits.join("<br>")}</div>` : "";
}

export function printSaleReceipt(result: {
  nomor: string;
  total: number;
  subtotal: number;
  ppnTambah?: number;
  diskon: number;
  bayarTunai: number;
  kembalian: number;
  transfer: number;
  status: string;
  metode: string;
  bank: string;
  customer: string;
  kasir: string;
  waktu?: string;
  reprint?: boolean;
  /** Siapa pembuat nota: nota dari Kasir bertuliskan "Kasir", nota buatan Admin bertuliskan "Admin". */
  creator?: "Admin" | "Kasir";
  /** Nota manual: tidak menampilkan blok metode bayar kecuali bon. */
  manual?: boolean;
  tanggalLunas?: string;
  keterangan?: string;
  lines: Array<{ nama: string; qty: number; satuan: string; harga: number; kodePajak?: string; merek?: string; partNumber?: string; partNumbersAlt?: string; alt?: string; masuk?: boolean; catatan?: string }>;
}) {
  const lines = Array.isArray(result.lines) ? result.lines : [];
  const items = lines
    .map((line) => {
      const title = `${line.nama || "-"}${line.kodePajak ? ` (${line.kodePajak})` : ""}`;
      return `<div class="item"><div class="name">${esc(title)}</div>${line.catatan && String(line.catatan).trim() ? `<div class="cat">Catatan: ${esc(String(line.catatan).trim())}</div>` : ""}${itemIdentity({ merek: line.merek, partNumber: line.partNumber, partNumbersAlt: line.partNumbersAlt || line.alt })}${line.masuk ? `<div class="line"><span>${esc(line.qty)} ${esc(line.satuan)}</span><span>Barang masuk</span></div>` : Number(line.harga) > 0 ? `<div class="line"><span>${esc(line.qty)} ${esc(line.satuan)} x ${esc(money(line.harga))}</span><span>${esc(money(Number(line.harga) * Number(line.qty)))}</span></div>` : `<div class="line"><span>${esc(line.qty)} ${esc(line.satuan)}</span><span>-</span></div>`}</div>`;
    })
    .join("");
  const lunasBon = result.status !== "Bon" && Boolean(result.tanggalLunas);
  const pay =
    result.status === "Bon"
      ? `<div class="bon">BON / BELUM LUNAS</div>`
      : lunasBon
        ? `<div class="paid">BON LUNAS</div><div class="note" style="text-align:center">Dilunasi: ${esc(whenText(result.tanggalLunas))}</div>`
        : result.manual
          ? ""
          : `<table>${slipRow("Metode", result.metode)}${result.bank ? slipRow("Bank", result.bank) : ""}${result.metode === "Tunai" ? `${slipRow("Terima", money(result.bayarTunai))}${slipRow("Kembali", money(result.kembalian))}` : ""}${result.metode === "Split" ? `${slipRow("Tunai", money(result.bayarTunai))}${slipRow("Transfer", money(result.transfer))}` : ""}${result.metode === "Transfer" ? slipRow("Transfer", money(result.transfer || result.total)) : ""}</table>`;
  openSlip(
    result.nomor,
    `${result.reprint ? `<div class="copy">SALINAN / CETAK ULANG</div>` : ""}
    <table>
      ${slipRow("No", result.nomor)}
      ${slipRow("Waktu", whenText(result.waktu || new Date().toISOString()))}
      ${slipRow(result.creator || "Kasir", result.kasir)}
      ${slipRow("Pelanggan", result.customer || "Umum")}
    </table>
    <hr class="rule">
    ${items || `<div class="item">Tidak ada barang</div>`}
    <hr class="rule">
    <table>
      ${slipRow("Subtotal", money(Number(result.subtotal) > 0 ? result.subtotal : lines.reduce((sum, l) => sum + Number(l.harga) * Number(l.qty), 0)))}
      ${Number(result.diskon) > 0 ? slipRow("Diskon", `- ${money(result.diskon)}`) : ""}
    ${Number(result.ppnTambah) > 0 ? slipRow("PPN", money(result.ppnTambah)) : ""}
      ${slipRow("TOTAL", money(result.total), true)}
    </table>
    ${pay ? `<hr class="rule">${pay}` : ""}`,
  );
}

export function printStoredSale(invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>) {
  printSaleReceipt({
    creator: String(invoice.source) === "Manual" ? "Admin" : "Kasir",
    tanggalLunas: invoice.tanggal_lunas ? String(invoice.tanggal_lunas) : "",
    nomor: String(invoice.nomor || ""),
    waktu: String(invoice.tanggal || ""),
    kasir: String(invoice.kasir || "-"),
    customer: String(invoice.tujuan || "Umum"),
    subtotal: Number(invoice.subtotal || 0),
    diskon: Number(invoice.diskon || 0),
    total: Number(invoice.total || 0),
    status: String(invoice.status_bayar || ""),
    metode: String(invoice.metode_bayar || ""),
    bank: String(invoice.bank_transfer || ""),
    bayarTunai: Number(invoice.bayar_tunai || 0),
    kembalian: Number(invoice.kembalian || 0),
    transfer: Number(invoice.transfer_amount || 0),
    reprint: true,
    lines: lines.map((line) => ({
      nama: String(line.custom_item || line.product_nama || line.nama || "Barang"),
      qty: Number(line.jumlah || line.qty || 0),
      satuan: String(line.satuan || ""),
      harga: Number(line.harga_satuan || line.harga || 0),
      kodePajak: String(line.kode_pajak || line.kodePajak || ""),
      merek: String(line.merek || line.product_merek || ""),
      partNumber: String(line.part_number || line.product_part || line.partNumber || ""),
      partNumbersAlt: String(line.part_numbers_alt || line.product_alt || line.alt || ""),
      catatan: String(line.catatan ?? ""),
    })),
  });
}

export function printStoredManual(invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>) {
  // Tampilan sama dengan struk kasir; bedanya label pembuat "Admin" dan tanpa metode bayar kecuali bon.
  const keluar = lines.filter((line) => line.jenis !== "MASUK");
  const masuk = lines.filter((line) => line.jenis === "MASUK");
  const toLine = (line: Record<string, unknown>) => ({
    nama: String(line.custom_item || line.product_nama || line.nama || "Barang"),
    qty: Number(line.jumlah || 0),
    satuan: String(line.satuan || ""),
    harga: Number(line.harga_satuan || 0),
    kodePajak: String(line.kode_pajak || ""),
    merek: String(line.merek || line.product_merek || ""),
    partNumber: String(line.part_number || line.product_part || ""),
    partNumbersAlt: String(line.part_numbers_alt || line.product_alt || ""),
    catatan: String(line.catatan ?? ""),
  });
  const hitung = keluar.reduce((sum, line) => sum + Number(line.harga_satuan || 0) * Number(line.jumlah || 0), 0);
  const total = Number(invoice.total || 0) > 0 ? Number(invoice.total) : hitung;
  const isBon = String(invoice.metode_bayar) === "Bon" || String(invoice.status_bayar) === "Bon";
  printSaleReceipt({
    creator: "Admin",
    nomor: String(invoice.nomor || ""),
    waktu: String(invoice.tanggal || ""),
    kasir: String(invoice.kasir || "-"),
    customer: String(invoice.tujuan || "Umum"),
    subtotal: total,
    diskon: 0,
    ppnTambah: invoice.ppn_mode === "exclude" ? Number(invoice.ppn_rp || 0) : 0,
    total,
    status: isBon ? String(invoice.status_bayar || "Bon") : "Lunas",
    metode: isBon ? "Bon" : "",
    bank: "",
    bayarTunai: 0,
    kembalian: 0,
    transfer: 0,
    tanggalLunas: invoice.tanggal_lunas ? String(invoice.tanggal_lunas) : "",
    manual: true,
    reprint: false,
    lines: [...keluar, ...masuk].map((line) => ({ ...toLine(line), masuk: line.jenis === "MASUK" })),
  });
}

/** Cetak ulang nota sesuai pembuatnya: nota manual (Admin) memakai format mutasi, nota kasir memakai format struk. */
export function printStoredNota(invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>) {
  if (String(invoice.source) === "Manual") printStoredManual(invoice, lines);
  else printStoredSale(invoice, lines);
}

export function printReturSlip(row: Record<string, unknown>) {
  const items = asList(row.items);
  const exchange = asList(row.exchangeItems ?? row.exchange_items);
  const itemRows = items
    .map((item) => `<div class="item"><div class="name">${esc(item.nama || "Barang")}</div>${item.kode_pajak ? `<div class="meta">KDP: ${esc(item.kode_pajak)}</div>` : ""}${itemIdentity({ merek: String(item.merek || ""), partNumber: String(item.part_number || item.partNumber || ""), partNumbersAlt: String(item.part_numbers_alt || item.alt || "") })}<div class="line"><span>${esc(item.qty)} ${esc(item.satuan || "")} x ${esc(money(item.harga))}</span><span>${esc(money(item.subtotal ?? Number(item.harga) * Number(item.qty)))}</span></div></div>`)
    .join("");
  const exRows = exchange
    .map((item) => `<div class="item"><div class="name">${esc(item.nama || "Barang")}</div>${item.kode_pajak ? `<div class="meta">KDP: ${esc(item.kode_pajak)}</div>` : ""}${itemIdentity({ merek: String(item.merek || ""), partNumber: String(item.part_number || item.partNumber || ""), partNumbersAlt: String(item.part_numbers_alt || item.alt || "") })}<div class="line"><span>${esc(item.qty)} ${esc(item.satuan || "")} x ${esc(money(item.harga))}</span><span>${esc(money(item.subtotal ?? Number(item.harga) * Number(item.qty)))}</span></div></div>`)
    .join("");
  const direction = String(row.direction || row.payment_direction || "");
  const note = direction === "REFUND" ? "Toko mengembalikan uang" : direction === "ADDITIONAL_PAYMENT" ? "Pelanggan menambah bayar" : "Nilai impas";
  openSlip(
    String(row.id || "Retur"),
    `<div class="copy">NOTA RETUR / TUKAR</div>
    <table>
      ${slipRow("No Retur", String(row.id || ""))}
      ${row.nomorTukar ? slipRow("Nota Tukar", String(row.nomorTukar)) : ""}
      ${slipRow("Nota Asal", String(row.parent || row.parent_invoice || ""))}
      ${slipRow("Waktu", whenText(row.tanggal || new Date().toISOString()))}
      ${slipRow("Kasir", String(row.kasir || "-"))}
      ${slipRow("Pelanggan", String(row.customer || row.pelanggan || "Umum"))}
    </table>
    <hr class="rule">
    <div class="name">Barang kembali</div>
    ${itemRows || `<div class="item">Tidak ada</div>`}
    <hr class="rule">
    <div class="name">Barang tukar</div>
    ${exRows || `<div class="item">Tidak ada</div>`}
    <hr class="rule">
    <table>
      ${slipRow("Nilai retur", money(row.retur ?? row.retur_value))}
      ${slipRow("Nilai tukar", money(row.exchange ?? row.exchange_value))}
      ${slipRow("Selisih", money(row.net ?? row.net_amount), true)}
      ${slipRow("Arah", note)}
      ${slipRow("Metode", String(row.metode || row.metode_bayar || "-"))}
      ${row.bank || row.bank_transfer ? slipRow("Bank", String(row.bank || row.bank_transfer)) : ""}
    </table>`,
  );
}

export function printCashDaily(input: {
  start: string;
  end: string;
  tunai: number;
  transfer: number;
  bon: number;
  masuk: number;
  keluar: number;
  refundCash: number;
  refundTf: number;
  tambahCash?: number;
  tambahTf?: number;
  laci: number;
  invoices: Array<Record<string, unknown>>;
  moves: Array<Record<string, unknown>>;
  returs: Array<Record<string, unknown>>;
}) {
  const kosong = (cols: number, text: string) => `<tr><td colspan="${cols}" class="center" style="color:#999">${text}</td></tr>`;
  const jam = (value: unknown) => whenText(value);
  const show = (value: number) => (value ? money(value) : "-");
  type Buku = { waktu: unknown; ref: string; jenis: string; kasir: string; metode: string; masuk: number; keluar: number; net: number; transfer: number; bon: number };
  const buku: Buku[] = [];
  for (const row of input.invoices) {
    const metode = String(row.metode_bayar || "-");
    const bank = String(row.bank_transfer || "");
    const diterima = Number(row.bayar_tunai || 0);
    const kembali = Number(row.kembalian || 0);
    const lunas = row.status_bayar === "Lunas";
    const tunai = lunas && (metode === "Tunai" || metode === "Split");
    const tf = !lunas ? 0 : metode === "Transfer" ? Number(row.total) : metode === "Split" ? Number(row.transfer_amount) : 0;
    buku.push({
      waktu: row.tanggal,
      ref: String(row.nomor || ""),
      jenis: `${row.keterangan === "Bon (Lunas)" ? "BON LUNAS" : row.status_bayar === "Bon" ? "BON" : "PENJUALAN"} · ${row.tujuan || "Umum"}${row.keterangan ? ` · ${row.keterangan}` : ""}`,
      kasir: String(row.kasir || "-"),
      metode: bank ? `${metode} / ${bank}` : metode,
      masuk: tunai ? diterima : 0,
      keluar: tunai ? kembali : 0,
      net: tunai ? diterima - kembali : 0,
      transfer: tf,
      bon: row.status_bayar === "Bon" ? Number(row.total) : 0,
    });
  }
  for (const row of input.moves) {
    const jumlah = Number(row.jumlah || 0);
    const masuk = row.jenis === "MASUK";
    buku.push({
      waktu: row.tanggal,
      ref: masuk ? "TAMBAHAN" : "PENGELUARAN",
      jenis: `${masuk ? "TAMBAHAN KAS" : "PENGELUARAN KAS"}${row.keterangan ? ` — ${row.keterangan}` : ""}`,
      kasir: String(row.kasir || "-"),
      metode: "Cash / Laci",
      masuk: masuk ? jumlah : 0,
      keluar: masuk ? 0 : jumlah,
      net: masuk ? jumlah : -jumlah,
      transfer: 0,
      bon: 0,
    });
  }
  for (const row of input.returs) {
    const tunai = row.metode_bayar !== "Transfer";
    const nilai = tunai ? Number(row.cash_amount) : Number(row.transfer_amount);
    const refund = row.payment_direction === "REFUND";
    const tambah = row.payment_direction === "ADDITIONAL_PAYMENT";
    buku.push({
      waktu: row.tanggal,
      ref: String(row.id || ""),
      jenis: `${refund ? "REFUND RETUR" : tambah ? "TAMBAH BAYAR" : "TUKAR IMPAS"} · ${row.pelanggan || "Umum"}${row.parent_invoice ? ` · nota ${row.parent_invoice}` : ""}`,
      kasir: String(row.kasir || "-"),
      metode: String(row.metode_bayar || "-"),
      masuk: tambah && tunai ? nilai : 0,
      keluar: refund && tunai ? nilai : 0,
      net: tunai ? (refund ? -nilai : tambah ? nilai : 0) : 0,
      transfer: tunai ? 0 : refund ? -nilai : tambah ? nilai : 0,
      bon: 0,
    });
  }
  buku.sort((a, b) => String(a.waktu).localeCompare(String(b.waktu)));
  const uangMasuk = buku.reduce((sum, row) => sum + Math.max(0, row.net), 0);
  const uangKeluar = buku.reduce((sum, row) => sum + Math.max(0, -row.net), 0);
  const bersih = buku.reduce((sum, row) => sum + row.net, 0);
  const transferBersih = input.transfer - input.refundTf + Number(input.tambahTf || 0);
  const bukuHtml = buku.map((row, index) => `<tr><td class="center">${index + 1}</td><td>${esc(jam(row.waktu))}</td><td>${esc(row.ref)}</td><td>${esc(row.jenis)}</td><td>${esc(row.kasir)}</td><td>${esc(row.metode)}</td><td class="right">${show(row.masuk)}</td><td class="right">${show(row.keluar)}</td><td class="right">${row.net ? money(row.net) : "-"}</td><td class="right">${row.transfer ? money(row.transfer) : "-"}</td><td class="right">${show(row.bon)}</td></tr>`).join("") || kosong(11, "Tidak ada transaksi");
  const jual = input.invoices.filter((row) => row.status_bayar === "Lunas" && (row.metode_bayar === "Tunai" || row.metode_bayar === "Split"));
  const jualHtml = jual.map((row, index) => `<tr><td class="center">${index + 1}</td><td>${esc(jam(row.tanggal))}</td><td>${esc(row.nomor)}</td><td>${esc(row.kasir || "-")}</td><td class="right">${money(row.total)}</td><td class="right">${money(row.bayar_tunai)}</td><td class="right">${money(row.kembalian)}</td></tr>`).join("") || kosong(7, "Tidak ada transaksi tunai");
  const masukHtml = input.moves.filter((row) => row.jenis === "MASUK").map((row, index) => `<tr><td class="center">${index + 1}</td><td>${esc(jam(row.tanggal))}</td><td>${esc(row.kasir || "-")}</td><td>${esc(row.keterangan || "-")}</td><td class="right">${money(row.jumlah)}</td></tr>`).join("") || kosong(5, "Tidak ada tambahan modal");
  const keluarHtml = input.moves.filter((row) => row.jenis === "KELUAR").map((row, index) => `<tr><td class="center">${index + 1}</td><td>${esc(jam(row.tanggal))}</td><td>${esc(row.kasir || "-")}</td><td>${esc(row.keterangan || "-")}</td><td class="right">${money(row.jumlah)}</td></tr>`).join("") || kosong(5, "Tidak ada pengeluaran");
  const returHtml = input.returs.map((row, index) => {
    const net = Number(row.net_amount || 0);
    const text = net > 0 ? `(Refund) ${money(net)}` : net < 0 ? `(Tambahan) ${money(Math.abs(net))}` : money(0);
    return `<tr><td class="center">${index + 1}</td><td>${esc(jam(row.tanggal))}</td><td>${esc(row.id)}</td><td>${esc(row.pelanggan || "Umum")}</td><td class="right">${esc(text)}</td></tr>`;
  }).join("") || kosong(5, "Tidak ada retur barang");
  openPrint(
    "Laporan Kas Harian",
    `<style>table { font-size: 12px; border-collapse: collapse; } table th, table th:first-child, table th:last-child { border: 1px solid #0b2a66; border-radius: 0; background: #0b2a66; font-size: 10.5px; } table td { border: 1px solid #a9c4e8; padding: 5px 7px; font-weight: 600; } .stats b { font-size: 17px; }</style>
    <div class="judul"><h2>LAPORAN KAS HARIAN</h2><span>Periode: ${esc(tglPeriode(input.start, input.end))}</span></div>
    <div class="stats">
      <div><span>Total Penjualan</span><b>${money(input.invoices.reduce((sum, row) => sum + Number(row.total || 0), 0))}</b><small>Semua nota kasir</small></div>
      <div><span>Uang Masuk Laci</span><b>${money(uangMasuk)}</b><small>Penjualan Cash + Tambahan</small></div>
      <div><span>Uang Keluar Laci</span><b>${money(uangKeluar)}</b><small>Refund tunai + pengeluaran</small></div>
      <div><span>Pergerakan Bersih Laci</span><b>${money(bersih)}</b></div>
      <div><span>Transfer Bersih</span><b>${money(transferBersih)}</b></div>
      <div><span>Bon / Piutang</span><b>${money(input.bon)}</b></div>
    </div>
    <h3>1. Buku Keuangan Harian — Semua Penambahan & Pengurangan</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Ref</th><th>Jenis</th><th>Kasir</th><th>Metode / Bank</th><th class="right">Laci Masuk</th><th class="right">Laci Keluar</th><th class="right">Net Laci</th><th class="right">Transfer</th><th class="right">Bon</th></tr></thead><tbody>${bukuHtml}</tbody></table>
    <h3>2. Rincian Pemasukan Kas (Penjualan)</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Invoice</th><th>Kasir</th><th class="right">Total Belanja</th><th class="right">Uang Diterima</th><th class="right">Kembalian</th></tr></thead><tbody>${jualHtml}</tbody></table>
    <h3>3. Uang Masuk Tambahan — untuk apa</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Kasir</th><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${masukHtml}</tbody></table>
    <h3>4. Uang Keluar — untuk apa</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>Kasir</th><th>Keterangan</th><th class="right">Jumlah</th></tr></thead><tbody>${keluarHtml}</tbody></table>
    <h3>5. Rincian Retur & Tukar Barang</h3>
    <table><thead><tr><th>No</th><th>Waktu</th><th>No Retur</th><th>Pelanggan</th><th class="right">Selisih</th></tr></thead><tbody>${returHtml}</tbody></table>`,
    true,
    true,
  );
}

/** Kolom yang bisa dipilih untuk cetak PDF Laporan Stok (urutan di sini = urutan di kertas). */
export const STOCK_COLUMNS = [
  { key: "no", label: "No", head: "No", def: true },
  { key: "nama", label: "Nama Barang (beserta merek)", head: "Nama", def: true },
  { key: "kategori", label: "Kategori", head: "Kategori", def: true },
  { key: "merek", label: "Merek (kolom sendiri)", head: "MRK", def: false },
  { key: "partNumber", label: "PN (PNA tampil di bawahnya)", head: "PN", def: true },
  { key: "kodePajak", label: "KDP", head: "KDP", def: true },
  { key: "stokMin", label: "Min Stok", head: "Min Stok", def: false },
  { key: "stok", label: "Stok Akhir", head: "Stok Akhir", def: true },
  { key: "hargaJual", label: "Harga Jual", head: "Harga Jual", def: true },
  { key: "status", label: "Status", head: "Status", def: false },
] as const;

export type StockColumnKey = (typeof STOCK_COLUMNS)[number]["key"];
export const DEFAULT_STOCK_COLUMNS: StockColumnKey[] = STOCK_COLUMNS.filter((col) => col.def).map((col) => col.key);

export function printStockReport(items: Array<{ nama: string; merek?: string; partNumber?: string; partNumbersAlt?: string; kodePajak?: string; kategori?: string; stokMin: number; stok: number; satuan: string; hargaJual: number; hargaBeli: number }>, info?: { kategori?: string; merek?: string; tanggal?: string; filter?: string; groupByKategori?: boolean; groupByMerek?: boolean; columns?: readonly string[] }) {
  if (!items.length) throw new Error("Tidak ada data laporan untuk dicetak.");
  const wanted = info?.columns ?? DEFAULT_STOCK_COLUMNS;
  const cols = STOCK_COLUMNS.filter((col) => wanted.includes(col.key));
  if (!cols.length) throw new Error("Pilih minimal satu kolom untuk dicetak.");
  const keys: string[] = cols.map((col) => col.key);
  let lastKategori: string | null = null;
  const kategori = info?.kategori?.trim() || "Semua Kategori";
  const tanggal = info?.tanggal || new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const merekText = info?.merek?.trim() || "";
  const judulBagian = merekText ? (kategori === "Semua Kategori" ? merekText : `${merekText} · ${kategori}`) : kategori;
  const judul = `STOK ${judulBagian.toUpperCase()} PER TANGGAL ${tanggal.toUpperCase()}`;
  let totalStok = 0;
  let modal = 0;
  const cell = (key: string, item: (typeof items)[number], index: number): string => {
    switch (key) {
      case "no": return `<td class="center no">${index + 1}</td>`;
      case "nama": return `<td><b>${esc(item.nama)}</b>${rinci(item, [...(keys.includes("kodePajak") ? ["KDP"] : []), ...(keys.includes("partNumber") ? ["PN", "PNA"] : []), ...(keys.includes("merek") ? ["MRK"] : [])])}</td>`;
      case "kategori": return `<td>${esc(item.kategori || "-")}</td>`;
      case "merek": return `<td>${esc(item.merek || "-")}</td>`;
      case "partNumber": return `<td>${esc(item.partNumber || "-")}${item.partNumbersAlt ? `<span class="sub">PNA: ${esc(item.partNumbersAlt)}</span>` : ""}</td>`;
      case "kodePajak": return `<td class="center mono">${esc(item.kodePajak || "-")}</td>`;
      case "stokMin": return `<td class="center">${item.stokMin}</td>`;
      case "stok": return `<td class="center" style="font-weight:bold">${item.stok} ${esc(item.satuan)}</td>`;
      case "hargaJual": return `<td class="right">${Number(item.hargaJual || 0).toLocaleString("id-ID")}</td>`;
      default: {
        const status = item.stok <= 0 ? "HABIS" : item.stokMin > 0 && item.stok <= item.stokMin ? "KRITIS" : "CUKUP";
        const tone = status === "CUKUP" ? "pos" : "neg";
        return `<td class="center bold ${tone}">${status}</td>`;
      }
    }
  };
  const rows = items
    .map((item, index) => {
      totalStok += Number(item.stok);
      modal += Number(item.hargaBeli) * Number(item.stok);
      const cat = info?.groupByMerek ? (item.merek || "TANPA MEREK").trim() : (item.kategori || "TANPA KATEGORI").trim();
      let header = "";
      if ((info?.groupByMerek || info?.groupByKategori) && cat.toLowerCase() !== (lastKategori ?? "").toLowerCase()) {
        header = `<tr class="grp"><td colspan="${cols.length}"><b>${esc(cat).toUpperCase()}</b></td></tr>`;
      }
      lastKategori = cat;
      return `${header}<tr>${keys.map((key) => cell(key, item, index)).join("")}</tr>`;
    })
    .join("");
  const headAlign = (key: string) => (key === "no" ? ' class="center no"' : key === "hargaJual" ? ' class="right"' : ["no", "kodePajak", "stokMin", "stok", "status"].includes(key) ? ' class="center"' : "");
  const thead = `<tr>${cols.map((col) => `<th${headAlign(col.key)}>${col.head}</th>`).join("")}</tr>`;
  // Baris total hanya jika kolom Stok Akhir dan/atau Harga Jual ikut dicetak
  const firstTotal = keys.findIndex((key) => key === "stok" || key === "hargaJual");
  let tfoot = "";
  if (firstTotal >= 0) {
    const hasStok = keys.includes("stok");
    const hasHarga = keys.includes("hargaJual");
    const label = hasStok && hasHarga ? "Total Stok & Nilai Modal:" : hasStok ? "Total Stok:" : "Nilai Modal:";
    const lead = firstTotal > 0 ? `<td colspan="${firstTotal}" class="right bold">${label}</td>` : "";
    const rest = keys
      .slice(firstTotal)
      .map((key) => (key === "stok" ? `<td class="center bold">${totalStok}</td>` : key === "hargaJual" ? `<td class="right bold">${money(modal)}</td>` : "<td></td>"))
      .join("");
    tfoot = `<tfoot><tr>${lead}${rest}</tr></tfoot>`;
  }
  openPrint(
    judul,
    `<style>table { font-size: calc(14px * var(--s, 1)); border-collapse: collapse; } table th { font-size: calc(11.5px * var(--s, 1)); } td span, td .sub { font-size: calc(11.5px * var(--s, 1)) !important; font-weight: 700; color: #111827 !important; } td.mono { font-size: calc(13px * var(--s, 1)); } tr.grp td { font-size: calc(15px * var(--s, 1)); font-weight: 800; } td, th { overflow-wrap: break-word; } th.no, td.no { width: calc(34px * var(--s, 1)); white-space: nowrap; } table th, table th:first-child, table th:last-child { border: 1px solid #0b2a66; border-radius: 0; background: #0b2a66; } table td { border: 1px solid #a9c4e8; padding: calc(5px * var(--s, 1)) 8px; font-weight: 600; } tfoot { display: table-row-group; } tfoot td { background: #0b2a66; } ${cols.length > 8 ? "@page { size: A4 landscape; }" : ""}</style>
    <div class="judul"><h2>LAPORAN STOK AKHIR${judulBagian === "Semua Kategori" ? "" : ` - ${esc(judulBagian.toUpperCase())}`}</h2><span>Per ${esc(tanggal)}</span></div>
    <p style="margin:0 0 4px;font-weight:700;font-size:13px">${merekText ? `MRK: ${esc(merekText)} · ` : ""}Kategori: ${esc(kategori)} · ${items.length} barang${info?.filter ? ` · ${esc(info.filter)}` : ""}</p>
    <table><thead>${thead}</thead><tbody>${rows}</tbody>${tfoot}</table>`,
    cols.length > 8,
    true,
  );
}

export function printBarangTidakLaku(
  items: Array<{ nama: string; kode?: string; partNumber?: string; partNumbersAlt?: string; kodePajak?: string; merek?: string; kategori?: string; stok: number; satuan: string; modal: number; terakhirKeluar: string; terakhirMasuk: string; hariDiam: number | null }>,
  info: { periode: string; urutan: string; dataSejak?: string; jumlah: number; modal: number; terpotong?: boolean; q?: string },
) {
  if (!items.length) throw new Error("Tidak ada data laporan untuk dicetak.");
  const tgl = (iso: string) => (iso ? new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Makassar" }) : "-");
  const rp = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const rows = items
    .map((item, index) => {
      const chips = [
        item.merek ? `<span class="chip">${esc(item.merek)}</span>` : "",
        item.kodePajak ? `<span class="mono">[${esc(item.kodePajak)}]</span>` : "",
      ].filter(Boolean).join(" ");
      return `<tr>
        <td class="c">${index + 1}</td>
        <td><b>${esc(item.nama)}</b>${chips ? `<span class="sub">${chips}</span>` : ""}</td>
        <td>${esc(item.kategori || "-")}</td>
        <td class="mono">${esc(item.partNumber || item.kode || "-")}${item.partNumbersAlt ? `<span class="sub muted">PNA: ${esc(item.partNumbersAlt)}</span>` : ""}</td>
        <td class="r b">${Number(item.stok).toLocaleString("id-ID")} ${esc(item.satuan)}</td>
        <td class="r">${rp(item.modal)}</td>
        <td>${item.terakhirKeluar ? esc(tgl(item.terakhirKeluar)) : '<span class="muted">Belum ada</span>'}</td>
        <td>${item.terakhirMasuk ? esc(tgl(item.terakhirMasuk)) : '<span class="muted">-</span>'}</td>
        <td class="c b neg">${item.hariDiam == null ? "-" : `${Number(item.hariDiam).toLocaleString("id-ID")} hari`}</td>
      </tr>`;
    })
    .join("");
  const judul = `BARANG TIDAK LAKU - TANPA TRANSAKSI ${info.periode.toUpperCase()}`;
  openPrint(
    judul,
    `${GAYA_TABEL}<style>@page { size: A4 landscape; } table { font-size: 10.5px; } td, th { overflow-wrap: break-word; }</style>
    <div class="judul"><h2>BARANG TIDAK LAKU</h2><span>Tanpa transaksi ${esc(info.periode)}</span></div>
    <p>Urutan: ${esc(info.urutan)}${info.q ? ` · Pencarian: ${esc(info.q)}` : ""} · Dipantau sejak: ${esc(info.dataSejak ? tgl(info.dataSejak) : "-")}${info.terpotong ? ` · Hanya ${items.length.toLocaleString("id-ID")} barang pertama dicetak` : ""}</p>
    <div class="stats"><div><span>Barang Tidak Laku</span><b>${Number(info.jumlah).toLocaleString("id-ID")}</b></div><div><span>Modal Tertahan</span><b>${rp(info.modal)}</b></div><div><span>Periode</span><b>${esc(info.periode)}</b></div></div>
    <table><thead><tr><th class="c">No</th><th>Barang</th><th>Kategori</th><th>PN</th><th class="r">Stok</th><th class="r">Modal Tertahan</th><th>Terakhir Terjual</th><th>Terakhir Masuk</th><th class="c">Tanpa Transaksi</th></tr></thead><tbody>${rows}</tbody></table>`,
    true,
    true,
  );
}

export function printDebtReport(rows: Array<Record<string, unknown>>, start: string, end: string, status = "Semua") {
  if (!rows.length) throw new Error("Tidak ada data bon untuk dicetak.");
  const groups = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const name = String(row.tujuan || "Umum");
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  let sisa = 0;
  let lunas = 0;
  let cards = "";
  let noNota = 0;
  for (const [name, invoices] of groups) {
    const piutang = invoices.filter((inv) => inv.status_bayar === "Bon").reduce((sum, inv) => sum + Number(inv.total), 0);
    const sudah = invoices.filter((inv) => inv.status_bayar === "Lunas").reduce((sum, inv) => sum + Number(inv.total), 0);
    sisa += piutang;
    lunas += sudah;
    const notes = invoices.map((inv) => {
      const items = asList(inv.items);
      const itemRows = items.map((item, index) => `<tr><td class="center">${huruf(index)}</td><td><b>${esc(item.nama)}</b>${rinci(item)}</td><td class="center">${esc(item.qty)} ${esc(item.satuan || "")}</td><td class="right">${money(item.harga)}</td><td class="right bold">${money(Number(item.harga) * Number(item.qty))}</td></tr>`).join("");
      const lunasInfo = inv.status_bayar === "Lunas" && inv.tanggal_lunas ? `<br><span class="pos">Lunas: ${esc(whenText(inv.tanggal_lunas))}</span>` : "";
      const ket = inv.keterangan ? `<br><b>Keterangan:</b> ${esc(inv.keterangan)}` : "";
      return `<div class="nota"><div class="nota-head"><div><b>${++noNota}. Inv:</b> ${esc(inv.nomor)}<br><b>${String(inv.source) === "Manual" ? "Dibuat Admin" : "Kasir"}:</b> ${esc(inv.kasir || "-")}<br><b>Tgl Bon:</b> ${esc(whenText(inv.tanggal))}${lunasInfo}${ket}</div><div class="right"><b class="${inv.status_bayar === "Lunas" ? "pos" : "neg"}">${esc(String(inv.status_bayar || "").toUpperCase())}</b><br><b style="font-size:12px">Total: ${money(inv.total)}</b></div></div><table class="mini"><thead><tr><th class="center" style="width:30px">No</th><th>Nama Barang</th><th class="center">Qty</th><th class="right">Harga</th><th class="right">Subtotal</th></tr></thead><tbody>${itemRows || `<tr><td colspan="5" class="center">Tidak ada barang</td></tr>`}</tbody></table></div>`;
    }).join("");
    cards += `<div class="cust"><div class="cust-head"><h3>${esc(name)}</h3><div>Sisa Piutang: <b class="neg" style="font-size:13px">${money(piutang)}</b> <span class="muted">|</span> Histori Lunas: <b class="pos">${money(sudah)}</b></div></div>${notes}</div>`;
  }
  openPrint(
    "Laporan Piutang",
    `${GAYA_TABEL}
    <div class="judul"><h2>LAPORAN BON / PIUTANG</h2><span>Periode: ${esc(tglPeriode(start, end))} · Status: ${esc(status || "Semua")}</span></div>
    <div class="stats">
      <div><span>Total Sisa Piutang</span><b style="color:#dc2626">${money(sisa)}</b></div>
      <div><span>Total Histori Lunas</span><b style="color:#16a34a">${money(lunas)}</b></div>
    </div>
    ${cards}`,
    false,
    true,
  );
}

export function printHistoryReport(rows: Array<Record<string, unknown>>, start: string, end: string) {
  if (!rows.length) throw new Error("Tidak ada transaksi untuk dicetak.");
  // Dikelompokkan per nota (urutan kemunculan dipertahankan), tiap nota punya total sendiri, lalu ringkasan seluruh laporan.
  const groups = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const key = String(row.nomor || "-");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const sub = (text: unknown) => (text ? `<br><span style="color:#64748b;font-size:9px">${esc(text)}</span>` : "");
  let tunai = 0;
  let transfer = 0;
  let split = 0;
  let bon = 0;
  let manual = 0;
  let keluarAll = 0;
  let body = "";
  let noNota = 0;
  for (const [nomor, items] of groups) {
    const first = items[0];
    const source = String(first.source || "");
    const isBon = String(first.status_bayar) === "Bon";
    const keluar = items.filter((row) => String(row.jenis) !== "MASUK");
    const masuk = items.filter((row) => String(row.jenis) === "MASUK");
    const nilaiKeluar = keluar.reduce((sum, row) => sum + Number(row.harga_satuan || 0) * Number(row.jumlah || 0), 0);
    const nilaiMasuk = masuk.reduce((sum, row) => sum + Number(row.harga_satuan || 0) * Number(row.jumlah || 0), 0);
    const diskon = Math.min(Number(first.diskon || 0), nilaiKeluar);
    const ppnTambah = first.ppn_mode === "exclude" ? Number(first.ppn_rp || 0) : 0;
    const totalNota = Math.max(0, nilaiKeluar - diskon) + ppnTambah;
    if (source !== "Pemasok") {
      keluarAll += totalNota;
      if (isBon) bon += totalNota;
      else if (source === "Kasir") {
        if (first.metode_bayar === "Tunai") tunai += totalNota;
        else if (first.metode_bayar === "Transfer") transfer += totalNota;
        else if (first.metode_bayar === "Split") split += totalNota;
      } else if (source === "Manual") manual += totalNota;
    }
    const status = isBon ? "BON" : "LUNAS";
    const pembuat = source === "Manual" ? "Admin" : source === "Pemasok" ? "" : "Kasir";
    body += `<tr class="invoice-head"><td class="center">${++noNota}</td><td colspan="7">NOTA ${esc(nomor)} · ${esc(source || "-")}<span style="margin-left:12px">${esc(whenText(first.tanggal))}</span><b class="mitra">${esc(first.tujuan || "Umum")}</b>${pembuat && first.kasir ? `<span style="margin-left:12px">${pembuat}: ${esc(first.kasir)}</span>` : ""}<span style="margin-left:12px">${status}${first.metode_bayar && first.metode_bayar !== "-" ? ` · ${esc(first.metode_bayar)}` : ""}</span>${ketPengguna(first.keterangan) ? `<span style="margin-left:12px">Ket: ${esc(ketPengguna(first.keterangan))}</span>` : ""}</td></tr>`;
    for (const [index, row] of items.entries()) {
      const nilai = Number(row.harga_satuan || 0) * Number(row.jumlah || 0);
      const isMasuk = String(row.jenis) === "MASUK";
      const pnAlt = row.pn_alt || row.part_numbers_alt;
      body += `<tr><td class="center">${huruf(index)}</td><td>${esc(row.part_number || "-")}${sub(pnAlt ? `PNA: ${pnAlt}` : "")}</td><td>${esc(row.nama || "Barang")}${sub(row.merek)}${row.catatan && String(row.catatan).trim() ? `<br><span style="font-size:9px;font-style:italic">Catatan: ${esc(String(row.catatan).trim())}</span>` : ""}</td><td class="center mono">${esc(row.kode_pajak || "-")}</td><td class="center">${isMasuk ? "MASUK" : "KELUAR"}</td><td class="center" style="font-weight:bold">${esc(row.jumlah)} ${esc(row.satuan || "")}</td><td class="right">${Number(row.harga_satuan) ? money(row.harga_satuan) : "-"}</td><td class="right">${isMasuk ? "-" : nilai > 0 ? money(nilai) : "-"}</td></tr>`;
    }
    if (diskon > 0) body += `<tr class="invoice-total"><td colspan="7" class="right">Diskon</td><td class="right">- ${money(diskon)}</td></tr>`;
    if (ppnTambah > 0) body += `<tr class="invoice-total"><td colspan="7" class="right">PPN ditambahkan</td><td class="right">${money(ppnTambah)}</td></tr>`;
    body += `<tr class="invoice-total"><td colspan="7" class="right">TOTAL NOTA ${esc(nomor)} (${items.length} barang)${nilaiMasuk > 0 ? ` · nilai barang masuk ${money(nilaiMasuk)} (info, tidak dihitung)` : ""}</td><td class="right">${money(totalNota)}</td></tr>`;
  }
  openPrint(
    "Riwayat Transaksi",
    `<style>.mitra { display: inline-block; margin-left: 12px; padding: 1px 9px; border-radius: 4px; background: #f5b50a; color: #000; font-size: 13.5px; font-weight: 900; text-transform: uppercase; } tr.invoice-head { break-after: avoid; } table td { border: 1px solid #cbd5e1; padding: 5px 8px; font-weight: 600; } table th, table th:first-child, table th:last-child { border-radius: 0; background: #0b2a66; }</style>
    <div class="judul"><h2>LAPORAN RIWAYAT TRANSAKSI</h2><span>Periode: ${esc(tglPeriode(start, end))}</span></div>
    <div class="stats">
      <div><span>Total Nota</span><b>${groups.size}</b></div>
      <div><span>Total Nilai Barang Keluar</span><b>${money(keluarAll)}</b></div>
      <div><span>Tunai</span><b style="color:#16a34a">${money(tunai)}</b></div>
      <div><span>Transfer</span><b style="color:#2563eb">${money(transfer)}</b></div>
      ${split > 0 ? `<div><span>Split</span><b>${money(split)}</b></div>` : ""}
      <div><span>Bon</span><b style="color:#dc2626">${money(bon)}</b></div>
      <div><span>Nota Manual (tidak masuk kas)</span><b>${money(manual)}</b></div>
    </div>
    <table><thead><tr><th>No</th><th>PN</th><th>Nama Barang</th><th>KDP</th><th>Jenis</th><th>Qty</th><th>Harga</th><th>Total</th></tr></thead><tbody>${body}</tbody></table>
    <p class="foot">Total nota = jumlah nilai barang Keluar dikurangi diskon. Barang Masuk tidak ikut dihitung.</p>`,
    true,
    true,
  );
}

export function printSupplierReceiptReport(rows: Array<{
  invoiceNo: string;
  tanggalFaktur?: string; receivedAt: string;
  supplierName: string;
  notes?: string;
  totalQty: number;
  totalValue: number;
  items: Array<{ nama: string; partNumber?: string; kodePajak?: string; merek?: string; partNumbersAlt?: string; kategori?: string; qty: number; satuan: string; qtyDasar: number; hargaBeli: number }>;
}>, info?: { start?: string; end?: string; basis?: "terima" | "faktur" }) {
  if (!rows.length) throw new Error("Tidak ada data barang masuk pemasok untuk dicetak.");
  const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const period = tglPeriode(info?.start || "", info?.end || "");
  const totalValue = rows.reduce((sum, row) => sum + Number(row.totalValue || 0), 0);
  const totalQty = rows.reduce((sum, row) => sum + Number(row.totalQty || 0), 0);
  let noFaktur = 0;
  const body = rows.map((row) => {
    const date = row.receivedAt ? new Date(row.receivedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }) : "-";
    const itemRows = row.items.map((item, index) => `<tr><td class="c">${huruf(index)}</td><td class="mono">${esc(item.kodePajak || "-")}</td><td><b>${esc(item.nama)}</b>${rinci(item, ["PN", "KDP"])}<span class="sub">PN: ${esc(item.partNumber || "-")}</span></td><td>${esc(item.kategori || "-")}</td><td class="c">${esc(item.qty)} ${esc(item.satuan)}</td><td class="c">${esc(item.qtyDasar)}</td><td class="r">${money(item.hargaBeli)}</td><td class="r b">${money(Number(item.hargaBeli || 0) * Number(item.qty || 0))}</td></tr>`).join("");
    return `<tr class="grp"><td class="c"><b>${++noFaktur}</b></td><td colspan="7"><b>${esc(row.invoiceNo)}</b><span class="dot">•</span>Tgl faktur: ${esc(row.tanggalFaktur ? new Date(row.tanggalFaktur).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }) : "-")}<span class="dot">•</span>Tgl penerimaan: ${esc(date)}<span class="dot">•</span>${esc(row.supplierName)}${row.notes ? `<span class="dot">•</span><i>${esc(row.notes)}</i>` : ""}</td></tr>${itemRows}<tr class="sumrow"><td colspan="5" class="r">Total invoice</td><td class="c">${esc(row.totalQty)}</td><td></td><td class="r">${money(row.totalValue)}</td></tr>`;
  }).join("");
  openModernPrint(
    "Laporan Barang Masuk Pemasok",
    `${GAYA_TABEL}<style>@page { size: A4 landscape; }</style>
    <div class="judul"><h2>LAPORAN BARANG MASUK PEMASOK</h2><span>Periode ${info?.basis === "faktur" ? "tanggal faktur" : "penerimaan"}: ${esc(period)}</span></div>
    <div class="stats">
      <div><span>Total Invoice</span><b>${rows.length}</b></div>
      <div><span>Total Qty Dasar</span><b>${totalQty.toLocaleString("id-ID")}</b></div>
      <div><span>Total Nilai Pembelian</span><b>${money(totalValue)}</b></div>
    </div>
    <table class="grid"><thead><tr><th class="c" style="width:34px">No</th><th style="width:80px">KDP</th><th>Nama Barang</th><th>Kategori</th><th class="c">Qty</th><th class="c">Qty Dasar</th><th class="r">Harga Beli</th><th class="r">Subtotal</th></tr></thead><tbody>${body}</tbody></table>`,
    true,
    true,
  );
}


export function printSalesReport(
  notes: Array<{ nomor: string; tanggal: string; source: string; kasir: string; tujuan: string; metode_bayar: string; status_bayar: string; total: number; diskon: number; lines: Array<{ jenis: string; jumlah: number; satuan: string; harga_satuan: number; nama: string; part_number: string; merek?: string; pn_alt?: string; kode_pajak?: string }> }>,
  summary: Record<string, string | number>,
  start: string,
  end: string,
  sumberLabel: string,
) {
  const rp = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const num = (value: unknown) => Number(value || 0).toLocaleString("id-ID");
  const periode = start || end ? tglPeriode(start, end) : "Semua tanggal";
  const waktu = (iso: string) => (iso ? new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
  const totalQty = notes.reduce((sum, n) => sum + n.lines.filter((l) => l.jenis === "KELUAR").reduce((s, l) => s + l.jumlah, 0), 0);
  const body = notes
    .map((n, urut) => {
      const rows = n.lines
        .map((l, i) => `<tr><td class="center">${huruf(i)}</td><td>${esc(l.nama)}${rinci(l)}</td><td class="right">${num(l.jumlah)} ${esc(l.satuan)}</td><td class="right">${rp(l.harga_satuan)}</td><td class="right">${rp(l.harga_satuan * l.jumlah)}</td></tr>`)
        .join("");
      const status = n.status_bayar === "Bon" ? '<span class="bon">BON</span>' : "";
      return `<table style="margin-top:10px">
        <tr class="invoice-head"><td class="center"><b>${urut + 1}</b></td><td colspan="4"><b>${esc(n.nomor)}</b> · ${esc(waktu(n.tanggal))} · ${esc(n.source)}<br>${n.source === "Manual" ? "Admin" : "Kasir"}: ${esc(n.kasir || "-")} · Pelanggan: ${esc(n.tujuan || "Umum")} · Bayar: ${esc(n.metode_bayar || "-")} ${status}</td></tr>
        <tr><th class="center" style="width:28px">No</th><th>Barang</th><th class="right">Qty</th><th class="right">Harga</th><th class="right">Subtotal</th></tr>
        ${rows}
        ${n.diskon > 0 ? `<tr><td colspan="4" class="right">Diskon</td><td class="right">- ${rp(n.diskon)}</td></tr>` : ""}
        ${(() => { const ppn = n.total - n.lines.filter((l) => l.jenis !== "MASUK").reduce((sum, l) => sum + l.harga_satuan * l.jumlah, 0) + n.diskon; return n.source === "Manual" && ppn > 0 ? `<tr><td colspan="4" class="right">PPN</td><td class="right">${rp(ppn)}</td></tr>` : ""; })()}
        <tr class="invoice-total"><td colspan="4" class="right">TOTAL NOTA</td><td class="right">${rp(n.total)}</td></tr>
      </table>`;
    })
    .join("");
  openPrint(
    "Laporan Penjualan",
    `${GAYA_TABEL}
    <div class="judul"><h2>LAPORAN PENJUALAN PER NOTA</h2><span>Periode: ${esc(periode)}</span></div>
    <div class="info"><div>Sumber: ${esc(sumberLabel)}</div><div style="text-align:right">Jumlah nota: <b>${num(notes.length)}</b><br>Total barang keluar: <b>${num(totalQty)}</b></div></div>
    <div class="sum">
      <div><span>Total Penjualan (Kasir)</span><b>${rp(summary.omzet)}</b></div>
      <div><span>Tunai</span><span>${rp(summary.tunai)}</span></div>
      <div><span>Transfer / QRIS</span><span>${rp(summary.transfer)}</span></div>
      <div><span>Bon (belum dibayar)</span><span>${rp(summary.bon)}</span></div>
      <div><span>Diskon</span><span>${rp(summary.diskon)}</span></div>${Number(summary.manual_nota || 0) > 0 ? `
      <div><span>Total Transaksi Manual (${num(Number(summary.manual_nota))} nota)</span><b>${rp(summary.manual_total)}</b></div>
      <div><span>Bon Manual</span><span>${rp(summary.manual_bon)}</span></div>` : ""}
    </div>
    ${body || '<p class="center">Tidak ada transaksi pada periode ini.</p>'}
    <p style="font-size:9px;color:#555">Catatan: retur/tukar belum dikurangkan. Nilai barang = harga satuan × jumlah.</p>`,
    false,
    true,
  );
}

/** Gaya kertas faktur, dipakai faktur pembelian dan faktur penjualan. */
const GAYA_FAKTUR = `<style>.judul-f { display: flex; justify-content: space-between; align-items: stretch; margin: 6px 0 10px; border: 1.5px solid #f5b50a; border-radius: 10px; background: #fff7e0; overflow: hidden; } .judul-f > div:first-child { background: #0b2a66; color: #fff; padding: 8px 40px 8px 18px; border-radius: 0 0 40px 0; } .judul-f h2 { color: #fff; font-style: italic; font-size: 23px; } .judul-f i { font-size: 12px; } .judul-f dl { display: flex; align-items: center; gap: 24px; margin: 0; padding: 6px 18px; } .judul-f dt { font-size: 10px; font-weight: 700; } .judul-f dd { margin: 0; font-size: 12.5px; font-weight: 800; } .card { border: 1.5px solid #0b2a66; background: #fff; } .card .kepala { display: block; margin: -10px -12px 8px; padding: 6px 12px; border-radius: 8px 8px 0 0; background: #0b2a66; color: #fff; font-weight: 800; font-size: 12px; } table th, table th:first-child, table th:last-child { border-radius: 0; background: #0b2a66; text-align: center; } table.grid td { border: 1px solid #a9c4e8; background: transparent !important; font-weight: 600; } .totals { border: 1.5px solid #0b2a66; width: 300px; } .trow { border-bottom: 1px solid #a9c4e8; font-weight: 600; } .trow.grand { background: #0b2a66; } .demikian { display: flex; align-items: center; gap: 10px; margin: 14px 0 0; font-style: italic; font-size: 10px; } .demikian::before, .demikian::after { content: ""; flex: 1; border-top: 1px solid #0b2a66; } .sign { margin-top: 12px; break-inside: avoid; } .sign-f > div { flex: 0 0 220px; width: 220px; display: flex; flex-direction: column; } .sign-f p:first-child { min-height: 3em; } .air { position: fixed; left: 30%; top: 45%; width: 40%; opacity: .07; z-index: -1; } .pita { margin-top: auto; padding: 12px 20px; color: #fff; font-size: 16px; font-weight: 800; font-style: italic; break-inside: avoid; background: linear-gradient(115deg, #0b2a66 80%, #fff 80% 82%, #0b2a66 82% 86%, #fff 86% 88%, #0b2a66 88% 92%, #fff 92%); border-top: 5px solid #f5b50a; }</style>`;

/**
 * Cetak satu faktur pembelian (barang masuk dari pemasok) dengan tampilan modern.
 * Kalau faktur ini sudah punya retur ke pemasok, cetakannya menampilkan kolom Retur, nilai bersih setelah retur,
 * dan nomor surat retur yang mengambil barang dari faktur ini, supaya jelas retur itu berasal dari faktur yang mana.
 */
export function printSupplierInvoice(
  row: {
    invoiceNo: string;
    tanggalFaktur?: string;
    receivedAt: string;
    supplierName: string;
    notes?: string;
    createdBy?: string;
    totalQty: number;
    totalValue: number;
    subtotal?: number; diskonNotaPersen?: number; diskonNotaRp?: number; ppnMode?: string; ppnPersen?: number; ppnDpp11?: boolean; ppnRp?: number;
    items: Array<{ nama: string; partNumber?: string; partNumbersAlt?: string; merek?: string; kodePajak?: string; qty: number; satuan: string; qtyDasar?: number; hargaBeli: number; diskonPersen?: number; diskonRp?: number; jumlah?: number; hargaNetto?: number; satuanDasar?: string; returQtyDasar?: number; returNilai?: number }>;
    returTotal?: number;
    returs?: Array<{ returNo: string; returnedAt?: string; total: number }>;
  },
  supplier?: { alamat?: string; telp?: string },
  draf = false,
) {
  const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;
  const date = row.receivedAt ? new Date(row.receivedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-";
  const shortDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }) : "-");
  const hasRetur = Number(row.returTotal || 0) > 0 || row.items.some((item) => Number(item.returQtyDasar || 0) > 0);
  const nets = row.items.map((item) => fakturLineNet({ ...item, qtyDasar: Number(item.qtyDasar ?? item.qty) }));
  const lines = row.items.map((item, index) => {
    const net = nets[index];
    return `<tr>
    <td class="c muted">${index + 1}</td>
    <td class="mono">${esc(item.kodePajak || "-")}</td>
    <td><b>${esc(item.nama)}</b>${item.merek ? `<span class="chip">${esc(item.merek)}</span>` : ""}<span class="sub">PN: ${esc(item.partNumber || "-")}${item.partNumbersAlt ? ` · PNA: ${esc(item.partNumbersAlt)}` : ""}</span></td>
    <td class="r">${Number(item.qty).toLocaleString("id-ID")} ${esc(item.satuan)}</td>
    ${hasRetur ? `<td class="r">${net.retur > 0 ? `<b style="color:#b91c1c">- ${esc(net.returText)}</b><span class="sub">sisa ${esc(net.netText)}</span>` : "-"}</td>` : ""}
    <td class="r">${money(item.hargaBeli)}${Number(item.diskonRp || 0) > 0 ? `<span class="sub">Diskon ${Number(item.diskonPersen || 0) > 0 ? `${Number(item.diskonPersen).toLocaleString("id-ID", { maximumFractionDigits: 4 })}% · ` : ""}${money(item.diskonRp)}</span>` : ""}</td>
    <td class="r b">${money(hasRetur ? net.net : net.gross)}</td>
  </tr>`;
  }).join("");
  const returTotal = hasRetur ? Number(row.returTotal || nets.reduce((sum, net) => sum + net.returNilai, 0)) : 0;
  const returList = hasRetur && row.returs?.length
    ? `<div class="notes" style="margin-top:8px"><span class="lbl">Retur ke pemasok dari faktur ini</span>${row.returs.map((t) => `<p><b class="mono">${esc(t.returNo)}</b> · ${esc(shortDate(t.returnedAt))} · ${money(t.total)}</p>`).join("")}</div>`
    : "";
  openModernPrint(
    `Faktur Pembelian ${row.invoiceNo}`,
    (draf ? CAP_DRAF : "") +
    `${GAYA_FAKTUR}<img class="air" src="${esc(shop.logo || (typeof location !== "undefined" ? `${location.origin}/brand/logo.png` : ""))}" alt="" onerror="this.style.display='none'">
    <div class="judul-f"><div><h2>Faktur Pembelian</h2><i>Purchase Invoice${hasRetur ? " · ada retur ke pemasok" : ""}</i></div><dl><div><dt>No. Invoice</dt><dd>${esc(row.invoiceNo)}</dd></div><div><dt>Tanggal Penerimaan</dt><dd>${esc(date)}</dd></div></dl></div>
    <div class="cards">
      <div class="card"><span class="kepala">Pihak Pemasok</span><b class="big">${esc(row.supplierName)}</b>${supplier?.alamat ? `<p>${esc(supplier.alamat)}</p>` : ""}${supplier?.telp ? `<p>Telp: ${esc(supplier.telp)}</p>` : ""}</div>
      <div class="card meta">
        <div><span>No. Invoice</span><b>${esc(row.invoiceNo)}</b></div>
        <div><span>Tanggal Invoice</span><b>${esc(row.tanggalFaktur ? new Date(row.tanggalFaktur).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-")}</b></div>
        <div><span>Tanggal Penerimaan</span><b>${esc(date)}</b></div>
        ${row.createdBy ? `<div><span>Dicatat oleh</span><b>${esc(row.createdBy)}</b></div>` : ""}
      </div>
    </div>
    <table class="grid">
      <thead><tr><th class="c" style="width:30px">No</th><th style="width:86px">KDP</th><th>Nama Barang</th><th class="r" style="width:80px">Kts</th>${hasRetur ? `<th class="r" style="width:110px">Retur</th>` : ""}<th class="r" style="width:96px">@Harga</th><th class="r" style="width:110px">${hasRetur ? "Total (Bersih)" : "Total Harga"}</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
    <div class="bottom">
      <div class="notes"><span class="lbl">Keterangan</span><p>${esc(row.notes || "-")}</p>${returList}</div>
      <div class="totals">
        <div class="trow"><span>Total Qty</span><span>${Number(row.totalQty || 0).toLocaleString("id-ID")}</span></div>
        ${Number(row.diskonNotaRp || 0) > 0 || (row.ppnMode && row.ppnMode !== "none") ? `<div class="trow"><span>Sub Total</span><span>${money(row.subtotal ?? row.totalValue)}</span></div>${Number(row.diskonNotaRp || 0) > 0 ? `<div class="trow"><span>Diskon${Number(row.diskonNotaPersen || 0) > 0 ? ` ${Number(row.diskonNotaPersen).toLocaleString("id-ID", { maximumFractionDigits: 4 })}%` : ""}</span><span>- ${money(row.diskonNotaRp)}</span></div>` : ""}${row.ppnMode && row.ppnMode !== "none" ? `<div class="trow"><span>PPN ${row.ppnPersen ?? 12}%${row.ppnDpp11 === false ? "" : " [DPP 11/12]"}${row.ppnMode === "include" ? " (sudah termasuk)" : ""}</span><span>${money(row.ppnRp)}</span></div>` : ""}` : ""}
        ${hasRetur ? `<div class="trow"><span>Total Faktur</span><span>${money(row.totalValue)}</span></div><div class="trow"><span>Retur</span><span style="color:#b91c1c">- ${money(returTotal)}</span></div><div class="trow grand"><span>Total Bersih</span><span>${money(Number(row.totalValue || 0) - returTotal)}</span></div>` : `<div class="trow grand"><span>Total</span><span>${money(row.totalValue)}</span></div>`}
      </div>
    </div>
    <p class="demikian">Demikian nota ini dibuat untuk dipergunakan sebagaimana mestinya.</p>
    <div class="sign"><div><p>Bagian Pembelian,</p><i></i></div><div><p>Hormat Kami,<br><b>${esc(shop.nama)}</b></p><i></i></div></div>`,
    false,
    "faktur",
  );
}

/**
 * Surat Retur Pembelian: bukti barang dikembalikan ke pemasok. Tiap baris menyebut faktur pembelian asalnya
 * (nomor + tanggal), supaya pemasok dan kita sama-sama bisa menelusuri barang itu berasal dari pengiriman yang mana.
 */
export function printSupplierReturn(
  row: {
    returNo: string;
    returnedAt: string;
    supplierName: string;
    notes?: string;
    createdBy?: string;
    totalQty: number;
    totalValue: number;
    items: Array<{ nama: string; partNumber?: string; partNumbersAlt?: string; merek?: string; kodePajak?: string; qty: number; satuan: string; hargaBeli: number; alasan?: string; invoiceNo: string; receivedAt?: string }>;
  },
  supplier?: { alamat?: string; telp?: string },
) {
  const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }) : "-");
  const date = row.returnedAt ? new Date(row.returnedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-";
  const lines = row.items.map((item, index) => `<tr>
    <td class="c muted">${index + 1}</td>
    <td><b>${esc(item.nama)}</b>${item.merek ? `<span class="chip">${esc(item.merek)}</span>` : ""}${item.kodePajak ? `<span class="chip">[${esc(item.kodePajak)}]</span>` : ""}<span class="sub">PN: ${esc(item.partNumber || "-")}${item.partNumbersAlt ? ` · PNA: ${esc(item.partNumbersAlt)}` : ""}</span></td>
    <td><span class="mono">${esc(item.invoiceNo)}</span><span class="sub">${esc(fmt(item.receivedAt))}</span></td>
    <td class="r">${Number(item.qty).toLocaleString("id-ID")} ${esc(item.satuan)}</td>
    <td class="r">${money(item.hargaBeli)}</td>
    <td class="r b">${money(Number(item.hargaBeli || 0) * Number(item.qty || 0))}</td>
    <td>${esc(item.alasan || "-")}</td>
  </tr>`).join("");
  const fakturs = [...new Map(row.items.map((item) => [item.invoiceNo, item.receivedAt])).entries()];
  const fakturText = fakturs.map(([no]) => no).join(", ");
  openModernPrint(
    `Retur Pembelian ${row.returNo}`,
    `${GAYA_TABEL}
    <div class="judul"><h2>RETUR PEMBELIAN</h2><span>No. ${esc(row.returNo)}${fakturText ? ` · dari Faktur ${esc(fakturText)}` : ""}</span></div>
    <div class="cards">
      <div class="card"><span class="lbl">Kepada (Pemasok)</span><b class="big">${esc(row.supplierName)}</b>${supplier?.alamat ? `<p>${esc(supplier.alamat)}</p>` : ""}${supplier?.telp ? `<p>Telp: ${esc(supplier.telp)}</p>` : ""}</div>
      <div class="card meta">
        <div><span>No. Retur</span><b class="mono">${esc(row.returNo)}</b></div>
        <div><span>Tanggal Retur</span><b>${esc(date)}</b></div>
        ${fakturs.map(([no, at]) => `<div><span>Faktur Asal</span><b class="mono">${esc(no)} · ${esc(fmt(at))}</b></div>`).join("")}
        ${row.createdBy ? `<div><span>Dibuat oleh</span><b>${esc(row.createdBy)}</b></div>` : ""}
      </div>
    </div>
    <table class="grid">
      <thead><tr><th class="c" style="width:30px">No</th><th>Nama Barang</th><th style="width:104px">Faktur Asal</th><th class="r" style="width:70px">Kts</th><th class="r" style="width:88px">@Harga</th><th class="r" style="width:100px">Total Harga</th><th style="width:110px">Alasan</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
    <div class="bottom">
      <div class="notes"><span class="lbl">Keterangan</span><p>${esc(row.notes || "-")}</p></div>
      <div class="totals">
        <div class="trow"><span>Total Qty</span><span>${Number(row.totalQty || 0).toLocaleString("id-ID")}</span></div>
        <div class="trow grand"><span>Total Retur</span><span>${money(row.totalValue)}</span></div>
      </div>
    </div>
    <div class="sign"><div><p>Dibuat oleh,</p><i></i></div><div><p>Pengantar / pengirim,</p><i></i></div><div><p>Diterima pemasok,</p><i></i></div></div>`,
    false,
    true,
  );
}

/** Laporan Stok Opname (landscape). Dipanggil dari tab Laporan di menu Stok Opname. */
export function printOpnameReport(
  items: Array<{
    nama: string;
    merek?: string;
    kode: string;
    kodePajak?: string;
    partNumber?: string;
    partNumbersAlt?: string;
    kategori?: string;
    satuan: string;
    stok: number;
    statusCek: string;
    hasil: string | null;
    stokFisik: number | null;
    selisih: number | null;
    dicekPada: string | null;
    petugas?: string;
  }>,
  info: { jenis: string; kategori?: string; dateFrom?: string; dateTo?: string },
) {
  if (!items.length) throw new Error("Tidak ada data laporan untuk dicetak.");
  const statusText: Record<string, string> = { BELUM_DICEK: "Belum Dicek", SUDAH_DICEK: "Sudah Dicek", PERLU_CEK_ULANG: "Perlu Cek Ulang" };
  const hasilText: Record<string, string> = { SESUAI: "Sesuai", SELISIH: "Ada Selisih", FISIK_HABIS: "Fisik Habis", STOK_SISTEM_0: "Stok Sistem 0" };
  const fmtDate = (iso: string | null) => {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(".", ":");
  };
  const sel = (n: number | null) => (n == null ? "-" : n > 0 ? `+${n}` : String(n));
  const kategori = info.kategori?.trim() || "Semua Kategori";
  const periode = info.dateFrom || info.dateTo ? ` · Tanggal periksa: ${tglPeriode(info.dateFrom || "", info.dateTo || "", "...", "...")}` : "";
  const tanggal = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Makassar" });
  const judul = `LAPORAN STOK OPNAME - ${info.jenis.toUpperCase()}`;
  const count = (fn: (i: (typeof items)[number]) => boolean) => items.filter(fn).length;
  const rows = items
    .map((item, index) => {
      const stale = item.statusCek === "PERLU_CEK_ULANG";
      const tone = item.hasil === "SESUAI" ? "pos" : item.hasil ? "neg" : "";
      return `<tr>
        <td class="center">${index + 1}</td>
        <td><b>${esc(item.nama)}${item.kodePajak ? ` (${esc(item.kodePajak)})` : ""}</b>${item.merek ? `<span class="sub">${esc(item.merek)}</span>` : ""}</td>
        <td>${esc(item.kategori || "-")}</td>
        <td class="mono">${esc(item.partNumber || item.kode || "-")}${item.partNumbersAlt ? `<span class="sub">PNA: ${esc(item.partNumbersAlt)}</span>` : ""}</td>
        <td class="center">${item.stok} ${esc(item.satuan)}</td>
        <td class="center">${item.stokFisik == null ? "-" : `${item.stokFisik} ${esc(item.satuan)}`}</td>
        <td class="center bold">${sel(item.selisih)}</td>
        <td class="center">${esc(statusText[item.statusCek] ?? item.statusCek)}</td>
        <td class="center ${stale ? "" : tone}">${item.hasil ? esc(hasilText[item.hasil] ?? item.hasil) + (stale ? " (lama)" : "") : "-"}</td>
        <td>${esc(fmtDate(item.dicekPada))}${item.petugas ? `<span class="sub">${esc(item.petugas)}</span>` : ""}</td>
      </tr>`;
    })
    .join("");
  openPrint(
    judul,
    `${GAYA_TABEL}<style>@page { size: A4 landscape; } table { font-size: 10.5px; } td, th { overflow-wrap: break-word; }</style>
    <div class="judul"><h2>LAPORAN STOK OPNAME</h2><span>${esc(info.jenis.toUpperCase())}</span></div>
    <p>Kategori: ${esc(kategori)}${esc(periode)} · Tanggal cetak: ${esc(tanggal)} · ${items.length} barang</p>
    <div class="stats">
      <div><span>Total barang</span><b>${items.length}</b></div>
      <div><span>Sudah dicek</span><b>${count((i) => i.statusCek === "SUDAH_DICEK")}</b></div>
      <div><span>Belum dicek</span><b>${count((i) => i.statusCek === "BELUM_DICEK")}</b></div>
      <div><span>Perlu cek ulang</span><b>${count((i) => i.statusCek === "PERLU_CEK_ULANG")}</b></div>
      <div><span>Ada selisih</span><b>${count((i) => i.statusCek === "SUDAH_DICEK" && !!i.hasil && i.hasil !== "SESUAI")}</b></div>
    </div>
    <table><thead><tr><th class="center">No</th><th>Nama Barang</th><th>Kategori</th><th>PN</th><th class="center">Stok Sistem</th><th class="center">Stok Fisik</th><th class="center">Selisih</th><th class="center">Status</th><th class="center">Hasil</th><th>Terakhir Dicek</th></tr></thead><tbody>${rows}</tbody></table>`,
    true,
    true,
  );
}

/** Surat Mutasi Barang: bukti perpindahan barang antara toko dan gudang (arah dan jumlah, siapa yang memindahkan, kolom tanda tangan). */
export function printSuratMutasi(doc: {
  nomor: string;
  tanggal: string;
  dari: string;
  ke: string;
  referensi?: string;
  catatan?: string;
  petugas?: string;
  items: Array<{ nama: string; kode?: string; partNumber?: string; partNumbersAlt?: string; merek?: string; kodePajak?: string; qtyText: string }>;
}) {
  const date = doc.tanggal ? new Date(doc.tanggal).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-";
  const lines = doc.items.map((item, index) => `<tr>
    <td class="c muted">${index + 1}</td>
    <td><b>${esc(item.nama)}</b>${rinci(item, ["PN"])}<span class="sub">PN: ${esc(item.partNumber || item.kode || "-")}</span></td>
    <td class="r b">${esc(item.qtyText)}</td>
  </tr>`).join("");
  openModernPrint(
    `Surat Mutasi ${doc.nomor}`,
    `${GAYA_TABEL}
    <div class="judul"><h2>SURAT MUTASI BARANG</h2><span>No. ${esc(doc.nomor)}</span></div>
    <div class="cards">
      <div class="card"><span class="lbl">Perpindahan barang</span><b class="big">${esc(doc.dari)} &rarr; ${esc(doc.ke)}</b>${doc.referensi ? `<p>${esc(doc.referensi)}</p>` : ""}</div>
      <div class="card meta">
        <div><span>Tanggal</span><b>${esc(date)}</b></div>
        ${doc.petugas ? `<div><span>Dipindahkan oleh</span><b>${esc(doc.petugas)}</b></div>` : ""}
      </div>
    </div>
    <table class="grid">
      <thead><tr><th class="c" style="width:30px">No</th><th>Nama Barang</th><th class="r" style="width:150px">Jumlah</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
    <div class="bottom"><div class="notes"><span class="lbl">Keterangan</span><p>${esc(doc.catatan || "-")}</p></div></div>
    <div class="sign"><div><p>Yang memindahkan,</p><i></i></div><div><p>Yang menerima,</p><i></i></div><div><p>Mengetahui (Admin),</p><i></i></div></div>`,
    false,
    true,
  );
}

/** Berita Acara Selisih Penerimaan: bukti barang kurang / rusak dibanding faktur pemasok (untuk klaim ke pemasok). */
export function printBeritaAcaraSelisih(doc: {
  invoiceNo: string;
  supplierName: string;
  receivedAt: string;
  petugas?: string;
  items: Array<{ nama: string; kode?: string; partNumber?: string; partNumbersAlt?: string; merek?: string; kodePajak?: string; qtyFaktur: string; selisih: string; diterima: string; catatan: string }>;
}) {
  const date = doc.receivedAt ? new Date(doc.receivedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-";
  const lines = doc.items.map((item, index) => `<tr>
    <td class="c muted">${index + 1}</td>
    <td><b>${esc(item.nama)}</b>${rinci(item, ["PN"])}<span class="sub">PN: ${esc(item.partNumber || item.kode || "-")}</span></td>
    <td class="r">${esc(item.qtyFaktur)}</td>
    <td class="r">${esc(item.diterima)}</td>
    <td class="r b">${esc(item.selisih)}</td>
    <td>${esc(item.catatan || "-")}</td>
  </tr>`).join("");
  openModernPrint(
    `Berita Acara Selisih ${doc.invoiceNo}`,
    `${GAYA_TABEL}
    <div class="judul"><h2>BERITA ACARA SELISIH</h2><span>Faktur ${esc(doc.invoiceNo)}</span></div>
    <div class="cards">
      <div class="card"><span class="lbl">Pemasok</span><b class="big">${esc(doc.supplierName)}</b></div>
      <div class="card meta">
        <div><span>No. Faktur</span><b class="mono">${esc(doc.invoiceNo)}</b></div>
        <div><span>Tanggal Terima</span><b>${esc(date)}</b></div>
        ${doc.petugas ? `<div><span>Diperiksa oleh</span><b>${esc(doc.petugas)}</b></div>` : ""}
      </div>
    </div>
    <table class="grid">
      <thead><tr><th class="c" style="width:30px">No</th><th>Nama Barang</th><th class="r" style="width:90px">Di Faktur</th><th class="r" style="width:90px">Diterima</th><th class="r" style="width:90px">Selisih</th><th>Keterangan</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
    <div class="sign"><div><p>Diperiksa oleh,</p><i></i></div><div><p>Mengetahui (Admin),</p><i></i></div><div><p>Pemasok / pengirim,</p><i></i></div></div>`,
    false,
    true,
  );
}

/** 1250000 menjadi "satu juta dua ratus lima puluh ribu". */
function terbilang(n: number): string {
  const satuan = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
  const eja = (x: number): string => {
    if (x < 12) return satuan[x];
    if (x < 20) return `${eja(x - 10)} belas`;
    if (x < 100) return `${eja(Math.floor(x / 10))} puluh ${eja(x % 10)}`;
    if (x < 200) return `seratus ${eja(x - 100)}`;
    if (x < 1000) return `${eja(Math.floor(x / 100))} ratus ${eja(x % 100)}`;
    if (x < 2000) return `seribu ${eja(x - 1000)}`;
    if (x < 1e6) return `${eja(Math.floor(x / 1000))} ribu ${eja(x % 1000)}`;
    if (x < 1e9) return `${eja(Math.floor(x / 1e6))} juta ${eja(x % 1e6)}`;
    if (x < 1e12) return `${eja(Math.floor(x / 1e9))} miliar ${eja(x % 1e9)}`;
    return `${eja(Math.floor(x / 1e12))} triliun ${eja(x % 1e12)}`;
  };
  return (eja(Math.round(Math.abs(n))) || "nol").replace(/\s+/g, " ").trim();
}

/** Faktur Penjualan A4 untuk pelanggan: barang keluar dari satu nota Kasir / Transaksi Manual. */
export function printSalesInvoice(invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>, buyer?: { alamat?: string; telp?: string; npwp?: string; namaNpwp?: string; alamatNpwp?: string }, bank?: { nama: string; rekening: string; atas_nama: string }) {
  const keluar = lines.filter((line) => line.jenis !== "MASUK");
  if (!keluar.length) throw new Error("Nota ini tidak punya barang keluar, jadi tidak ada faktur penjualan.");
  const nomor = String(invoice.nomor || "");
  const tanggal = invoice.tanggal ? new Date(String(invoice.tanggal)).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }) : "-";
  const nilai = (line: Record<string, unknown>) => Number(line.harga_satuan || 0) * Number(line.jumlah || 0);
  const kotor = keluar.reduce((sum, line) => sum + nilai(line), 0);
  const potonganBarang = keluar.reduce((sum, line) => sum + ((diskonBaris(line)?.awal ?? Number(line.harga_satuan || 0)) * Number(line.jumlah || 0) - nilai(line)), 0);
  const persenTeks = (n: number) => `${n.toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;
  const diskon = Math.min(Number(invoice.diskon || 0), kotor);
  const total = Number(invoice.total || 0) > 0 ? Number(invoice.total) : kotor - diskon;
  const ppnRp = Number(invoice.ppn_rp || 0);
  const status = String(invoice.status_bayar) === "Bon" ? "BON / BELUM LUNAS" : "LUNAS";
  const rows = keluar.map((line, index) => {
    const pn = String(line.product_part || line.part_number || "");
    const merek = String(line.merek || line.product_merek || "");
    const catatan = String(line.catatan ?? "").trim();
    return `<tr><td class="c muted">${index + 1}</td><td><b>${esc(line.custom_item || line.product_nama || "Barang")}</b>${merek ? `<span class="chip">${esc(merek)}</span>` : ""}${pn ? `<span class="sub">PN: ${esc(pn)}</span>` : ""}${catatan ? `<span class="sub">Catatan: ${esc(catatan)}</span>` : ""}</td><td class="r">${Number(line.jumlah || 0).toLocaleString("id-ID")} ${esc(line.satuan || "")}</td><td class="r">${money(diskonBaris(line)?.awal ?? line.harga_satuan)}</td><td class="r">${persenTeks(diskonBaris(line)?.diskon ?? 0)}</td><td class="r b">${money(nilai(line))}</td></tr>`;
  }).join("");
  openModernPrint(
    `Faktur Penjualan ${nomor}`,
    `${GAYA_FAKTUR}
    <div class="judul-f"><div><h2>Faktur Penjualan</h2><i>Sales Invoice</i></div><dl><div><dt>No. Faktur</dt><dd>${esc(nomor)}</dd></div><div><dt>Tanggal</dt><dd>${esc(tanggal)}</dd></div></dl></div>
    <div class="cards">
      <div class="card"><span class="kepala">Kepada (Pelanggan)</span><b class="big">${esc(invoice.tujuan || "Umum")}</b>${buyer?.alamat ? `<p>${esc(buyer.alamat)}</p>` : ""}${buyer?.telp ? `<p>Telp: ${esc(buyer.telp)}</p>` : ""}${buyer?.npwp ? `<p>NPWP/NIK: ${esc(buyer.npwp)}</p>` : ""}${buyer?.namaNpwp ? `<p>Nama NPWP: ${esc(buyer.namaNpwp)}</p>` : ""}${buyer?.alamatNpwp ? `<p>Alamat NPWP: ${esc(buyer.alamatNpwp)}</p>` : ""}</div>
      <div class="card meta">
        <div><span>Status</span><b>${status}</b></div>
        <div><span>Petugas</span><b>${esc(invoice.kasir || "-")}</b></div>
        ${invoice.jatuh_tempo && String(invoice.status_bayar) === "Bon" ? `<div><span>Jatuh Tempo</span><b>${esc(new Date(String(invoice.jatuh_tempo)).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }))}</b></div>` : ""}
      </div>
    </div>
    <table class="grid">
      <thead><tr><th class="c" style="width:30px">No</th><th>Nama Barang</th><th class="r" style="width:80px">Qty</th><th class="r" style="width:100px">Harga</th><th class="r" style="width:60px">Disc</th><th class="r" style="width:110px">Jumlah</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="bottom">
      <div class="notes"><span class="lbl">Terbilang</span><p><i>${esc(terbilang(total))} rupiah</i></p>${ketPengguna(invoice.keterangan) ? `<span class="lbl" style="margin-top:8px">Keterangan</span><p>${esc(ketPengguna(invoice.keterangan))}</p>` : ""}${bank && String(invoice.status_bayar) === "Bon" ? `<div style="margin-top:12px;border:1px solid #0b2a66;border-radius:8px;padding:8px 12px"><span class="lbl">Pembayaran transfer ke</span><p><b>${esc(bank.nama)} · ${esc(bank.rekening)}</b>${bank.atas_nama ? `<br>a.n. ${esc(bank.atas_nama)}` : ""}</p></div>` : ""}</div>
      <div class="totals">
        ${potonganBarang > 0 ? `<div class="trow"><span>Total Harga</span><span>${money(kotor + potonganBarang)}</span></div><div class="trow"><span>Diskon Barang (${persenTeks((potonganBarang / (kotor + potonganBarang)) * 100)})</span><span>- ${money(potonganBarang)}</span></div>` : ""}
        ${diskon > 0 || ppnRp > 0 || potonganBarang > 0 ? `<div class="trow"><span>Sub Total</span><span>${money(kotor)}</span></div>` : ""}
        ${diskon > 0 ? `<div class="trow"><span>Diskon Nota (${persenTeks((diskon / kotor) * 100)})</span><span>- ${money(diskon)}</span></div>` : ""}
        ${ppnRp > 0 ? `<div class="trow"><span>DPP Nilai Lain (11/12)</span><span>${money(Math.round(((total - ppnRp) * 11) / 12))}</span></div><div class="trow"><span>${invoice.ppn_mode === "include" ? "PPN 12% (sudah termasuk)" : "PPN 12%"}</span><span>${money(ppnRp)}</span></div>` : ""}
        <div class="trow grand"><span>Total</span><span>${money(total)}</span></div>
      </div>
    </div>
    <p class="demikian">Barang telah diterima dalam keadaan baik dan jumlah yang sesuai.</p>
    <div class="sign sign-f"><div><p>Diterima oleh,<br><b>${esc(invoice.tujuan || "Pelanggan")}</b></p><i></i><p><b>${esc(invoice.ttd_penerima) || "&nbsp;"}</b></p></div><div><p>Hormat Kami,<br><b>${esc(shop.nama)}</b></p><i></i><p><b>${esc(invoice.ttd_hormat) || "&nbsp;"}</b></p></div></div>`,
    false,
    "faktur",
  );
}

/** Kertas tanpa harga atau nota retur untuk faktur penjualan. */
function cetakLampiran(judul: string, nomor: string, pelanggan: string, catatan: string, items: Array<{ nama: string; qty: number; satuan: string; harga?: number; pn?: string }>, kiri: string, kanan: string, tanggal: string | Date = new Date(), nama: [string, string] = ["", ""]) {
  const harga = items.some((i) => i.harga !== undefined);
  const total = items.reduce((sum, i) => sum + (i.harga || 0) * i.qty, 0);
  openModernPrint(
    `${judul} ${nomor}`,
    `${GAYA_TABEL}
    <div class="judul"><h2>${esc(judul.toUpperCase())}</h2><span>Faktur ${esc(nomor)}</span></div>
    <p>Kepada: <b>${esc(pelanggan)}</b> · Tanggal: ${esc(tglSingkat(new Date(tanggal).toLocaleDateString("en-CA", { timeZone: "Asia/Makassar" })))}${catatan ? `<br>${esc(catatan)}` : ""}</p>
    <table><thead><tr><th class="center" style="width:40px">No</th><th>Nama Barang</th><th class="right" style="width:110px">Jumlah</th>${harga ? '<th class="right">Nilai</th>' : ""}</tr></thead>
    <tbody>${items.map((i, n) => `<tr><td class="center">${n + 1}</td><td>${esc(i.nama)}${i.pn ? `<br><small>PN: ${esc(i.pn)}</small>` : ""}</td><td class="right">${i.qty} ${esc(i.satuan)}</td>${harga ? `<td class="right">${money((i.harga || 0) * i.qty)}</td>` : ""}</tr>`).join("")}
    ${harga ? `<tr><td colspan="3" class="right">Total barang diretur (sebelum diskon / PPN)</td><td class="right">${money(total)}</td></tr>` : ""}</tbody></table>
    <div class="sign" style="margin-bottom:24px"><div><p>${kiri}</p><i></i><p><b>${esc(nama[0]) || "&nbsp;"}</b></p></div><div><p>${kanan}</p><i></i><p><b>${esc(nama[1]) || "&nbsp;"}</b></p></div></div>`,
    false,
    true,
  );
}

export function printSuratJalan(invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>, buyer?: { alamat?: string; telp?: string }) {
  const items = lines.filter((l) => l.jenis !== "MASUK").map((l) => ({ nama: String(l.custom_item || l.product_nama || "Barang"), qty: Number(l.jumlah), satuan: String(l.satuan || ""), pn: String(l.product_part || l.part_number || "") }));
  cetakLampiran("Surat Jalan", String(invoice.nomor), String(invoice.tujuan || "-"), [buyer?.alamat ? `Alamat: ${buyer.alamat}` : "", buyer?.telp ? `Telp: ${buyer.telp}` : ""].filter(Boolean).join(" · "), items, "Diterima oleh,", "Pengirim,", invoice.tanggal ? String(invoice.tanggal) : new Date(), [String(invoice.ttd_penerima || ""), String(invoice.ttd_hormat || "")]);
}

export function printReturFaktur(nomor: string, pelanggan: string, alasan: string, items: Array<{ nama: string; qty: number; satuan: string; harga: number }>, tanggal?: string) {
  cetakLampiran("Nota Retur Penjualan", nomor, pelanggan, alasan ? `Alasan: ${alasan}` : "", items, "Pelanggan,", "Diterima oleh,", tanggal);
}
