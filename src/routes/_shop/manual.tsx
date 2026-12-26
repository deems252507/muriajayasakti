import { InfoPembeli } from "@/components/shop/info-pembeli";
import { confirmDialog } from "@/lib/confirm";
import { PembayaranFaktur } from "@/components/shop/pembayaran-faktur";
import { SearchInput } from "@/components/shop/search-input";
import { useDraf } from "@/components/shop/draf";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useRef, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { isNetworkError, withTimeout } from "@/lib/shop/save-timeout";
import { newRequestToken } from "@/lib/shop/token";
import { inputClass, Mark, Panel, PrimaryButton } from "@/components/shop/shell";
import { listFilterBarang, listPartners, manualNota, searchProducts } from "@/lib/shop/api";
import { MultiFilter } from "@/components/shop/multi-filter";
import { digits, grouped, rupiah, todayInput } from "@/lib/shop/format";
import { PartnerPicker } from "@/components/shop/partner-picker";
import { CatatanBarang } from "@/components/shop/line-note";
import { MoreHits, useSearchPaging } from "@/lib/shop/search-paging";
import { hargaNet, ketikPersen, persen } from "@/lib/shop/diskon-baris";
import { openModernPrint } from "@/lib/shop/print";
import { useCustomPrice } from "@/lib/shop/custom-price";
import type { Partner, Product } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/manual")({ component: ManualPage });

type Jenis = "MASUK" | "KELUAR";
type Draft = { key: string; product: Product; jenis: Jenis; qty: number; isAlt: boolean; harga: number; own?: boolean; custom?: boolean; catatan?: string; diskon?: string };

/** Jam sekarang (WITA) HH:mm:ss, dipakai sebagai jam nota supaya urutan dan jam transaksi sesuai waktu input. */
function jamSekarang() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Makassar", hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}:${get("second")}`;
}

const konvOf = (item: Draft) => (item.isAlt && item.product.isiSatuanAlt > 0 ? item.product.isiSatuanAlt : 1);
const hargaDefault = (product: Product, isAlt: boolean) => (isAlt && product.isiSatuanAlt > 0 ? product.hargaJualAlt : product.hargaJual) || 0; // sama persis dengan Daftar Sparepart/Kasir; harga dus tidak dihitung otomatis
/** Harga baris saat jenisnya berganti: Keluar = harga jual katalog, Masuk = kosong (harga beli opsional, diisi sendiri). */
const hargaUntuk = (row: Draft, next: Jenis) => (row.custom ? row.harga : next === "MASUK" ? 0 : hargaDefault(row.product, row.isAlt));
const deltaOf = (item: Draft) => (item.jenis === "MASUK" ? 1 : -1) * item.qty * konvOf(item);

function ManualPage() {
  return <TransaksiForm me={Route.useRouteContext().me} />;
}

/** Form Transaksi Manual. Dengan `faktur`, form ini dipakai menu Penjualan: hanya barang Keluar, pelanggan wajib, ada PPN. */
export function TransaksiForm({ me, faktur = false, onSaved }: { me: { role: string }; faktur?: boolean; onSaved?: (nomor: string) => void }) {
  const kunci = faktur ? "faktur" : "manual";
  const [ppnMode, setPpnMode] = usePersistedState<"none" | "include" | "exclude">("faktur:ppn", "include");
  const [q, setQ] = usePersistedState(`${kunci}:q`, "");
  const [hits, setHits] = useState<Product[]>([]);
  const [kategori, setKategori] = usePersistedState<string[]>(`${kunci}:kategori`, []);
  const [merek, setMerek] = usePersistedState<string[]>(`${kunci}:merek`, []);
  const [opsi, setOpsi] = useState<{ categories: string[]; mereks: string[]; adaTanpaMerek: boolean }>({ categories: [], mereks: [], adaTanpaMerek: false });
  const adaFilter = kategori.length > 0 || merek.length > 0;
  const paging = useSearchPaging(q, hits, setHits, { kategori, merek });
  const [activeHit, setActiveHit] = useState(0);
  const [items, setItems] = usePersistedState<Draft[]>(`${kunci}:items`, []);
  const [tanggal, setTanggal] = usePersistedState(`${kunci}:tanggal`, todayInput());
  const [jenis, setJenis] = usePersistedState<Jenis>(`${kunci}:jenis`, faktur ? "KELUAR" : "MASUK");
  const [tujuan, setTujuan] = usePersistedState(`${kunci}:tujuan`, "");
  const [ket, setKet] = usePersistedState(`${kunci}:ket`, "");
  const [partners, setPartners] = useState<Partner[]>([]);
  const [bon, setBon] = usePersistedState(`${kunci}:bon`, false);
  const [customNama, setCustomNama] = useState("");
  const [customSatuan, setCustomSatuan] = useState("Item");
  const price = useCustomPrice();
  const [busy, setBusy] = useState(false);
  // Kunci klik ganda yang berlaku seketika (state busy baru terbaca di render berikutnya).
  const simpanLock = useRef(false);
  // Token percobaan simpan: isi sama = percobaan ulang (server mengembalikan nota yang sama, tidak dobel).
  const attempt = useRef<{ key: string; token: string } | null>(null);
  const [justAdded, setJustAdded] = useState<{ key: string; n: number } | null>(null);
  const opsiSiap = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (q.trim().length < 1 && !adaFilter) { setHits([]); paging.setTotal(0); return; }
    const timer = setTimeout(() => void searchProducts({ data: { q, kategori, merek } }).then((res) => { setHits(res.items); paging.setTotal(res.total); }).catch((error: Error) => toast.error(error.message)), 160);
    return () => clearTimeout(timer);
  }, [q, kategori, merek]);
  // Pilihan merek mengikuti kategori yang dipilih DAN kata cari (cari part number -> hanya merek barang itu).
  useEffect(() => {
    const timer = setTimeout(() => void listFilterBarang({ data: { kategori, q } }).then((res) => { opsiSiap.current = true; setOpsi(res); }).catch(() => undefined), 400);
    return () => clearTimeout(timer);
  }, [kategori, q]);
  // Merek terpilih yang tidak ada lagi di hasil pencarian dibuang dari pilihan.
  useEffect(() => {
    if (!opsiSiap.current) return;
    const ada = new Set(opsi.mereks.map((m) => m.toLowerCase()));
    if (opsi.adaTanpaMerek) ada.add("tanpa merek");
    setMerek((prev) => { const next = prev.filter((m) => ada.has(m.toLowerCase())); return next.length === prev.length ? prev : next; });
  }, [opsi]);
  useEffect(() => { setActiveHit(0); }, [hits]);
  useEffect(() => {
    if (me.role === "Owner" || me.role === "Kasir") return;
    void listPartners().then(setPartners).catch(() => setPartners([]));
  }, [me.role]);
  useEffect(() => {
    if (!justAdded) return;
    const el = qtyRefs.current[justAdded.key];
    el?.focus();
    el?.select();
  }, [justAdded]);

  /** Stok (pcs) barang setelah baris ini, dihitung berurutan dari atas (sama dengan urutan simpan di server). */
  function stokSetelah(baris: Draft) {
    const sampaiBarisIni = items.slice(0, items.findIndex((row) => row.key === baris.key) + 1);
    return baris.product.stok + sampaiBarisIni.filter((row) => !row.custom && row.product.id === baris.product.id).reduce((sum, row) => sum + deltaOf(row), 0);
  }
  const melebihi = items.filter((row) => !row.custom && row.jenis === "KELUAR" && stokSetelah(row) < 0);

  /** Tombol Masuk/Keluar: baris yang belum diatur sendiri ikut berubah. */
  function pilihJenis(next: Jenis) {
    setJenis(next);
    setItems((prev) => prev.map((row) => (row.own ? row : { ...row, jenis: next, harga: hargaUntuk(row, next) })));
  }

  function addItem(product: Product, isAlt: boolean) {
    if (isAlt && !(product.satuanAlt && product.isiSatuanAlt > 0)) return toast.error("Barang ini tidak punya satuan dus.");
    // Sama seperti Kasir & Penerimaan Barang: setiap kali ditambah jadi baris baru, walau barangnya sama.
    const key = `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setItems((prev) => [...prev, { key, product, jenis, qty: 1, isAlt, harga: jenis === "MASUK" ? 0 : hargaDefault(product, isAlt) }]);
    setJustAdded({ key, n: Date.now() });
    setQ("");
    setHits([]);
  }

  function addCustom() {
    const nama = customNama.trim();
    if (!nama) return toast.error("Isi nama barang custom dulu.");
    const satuan = customSatuan.trim() || "Item";
    const product: Product = {
      id: 0, kode: "", partNumber: "", partNumbersAlt: "", nama, kategori: "Lainnya", merek: "", satuan,
      stokMin: 0, stok: 0, hargaBeli: 0, hargaJual: 0, satuanAlt: "", isiSatuanAlt: 0, hargaJualAlt: 0,
      pajakStatus: "Non Pajak", kodePajak: "", keterangan: "",
    };
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const baru: Draft[] = price.lines.map((line, i) => ({ key: `custom-${stamp}-${i}`, product, custom: true, jenis, qty: line.qty, isAlt: false, harga: line.harga }));
    setItems((prev) => [...prev, ...baru]);
    setJustAdded({ key: baru[0].key, n: Date.now() });
    setCustomNama("");
    price.reset();
  }

  /** Syarat Bon: semua barang Keluar dan nama pelanggan terisi. Harga boleh Rp 0, bisa diedit nanti di menu Bon / Piutang. */
  const netOf = (row: Draft) => (faktur ? hargaNet(row.harga, row.diskon) : row.harga);
  const totalKeluarNilai = items.filter((row) => row.jenis === "KELUAR").reduce((sum, row) => sum + netOf(row) * row.qty, 0);
  const [diskon, setDiskon] = usePersistedState("faktur:diskon", 0);
  const [jatuhTempo, setJatuhTempo] = usePersistedState("faktur:tempo", "");
  const [penerima, setPenerima] = usePersistedState("faktur:penerima", "");
  // Nama "Hormat Kami" diingat untuk faktur berikutnya.
  const [hormat, setHormat] = usePersistedState("faktur:hormat", "");
  const potong = faktur ? Math.min(diskon, totalKeluarNilai) : 0;
  const dasar = totalKeluarNilai - potong;
  const tarif = (12 * 11) / 12 / 100;
  const ppnRp = !faktur || ppnMode === "none" ? 0 : Math.round(ppnMode === "exclude" ? dasar * tarif : (dasar * tarif) / (1 + tarif));
  const totalFaktur = dasar + (ppnMode === "exclude" ? ppnRp : 0);
  const pelangganKosong = faktur && (!tujuan.trim() || tujuan.trim().toLowerCase() === "umum");
  const bonMasalah: string[] = [];
  if (bon) {
    if (items.some((row) => row.jenis === "MASUK")) bonMasalah.push("Ada barang Masuk. Bon hanya untuk barang Keluar.");
    if (!tujuan.trim() || tujuan.trim().toLowerCase() === "umum") bonMasalah.push("Isi nama pelanggan di kolom Supplier / pelanggan / gudang.");
  }

  function setQty(key: string, raw: number) {
    setItems((prev) => prev.map((row) => (row.key === key ? { ...row, qty: Math.max(1, raw) } : row)));
  }

  function setHarga(key: string, raw: number) {
    setItems((prev) => prev.map((row) => (row.key === key ? { ...row, harga: Math.max(0, raw) } : row)));
  }

  function resetAll() {
    setItems([]);
    setQ("");
    setTujuan("");
    setKet("");
    setBon(false);
    setPenerima("");
    setTanggal(todayInput());
  }

  async function simpan() {
    if (simpanLock.current) return;
    simpanLock.current = true;
    try {
      await simpanInner();
    } finally {
      simpanLock.current = false;
    }
  }

  async function simpanInner() {
    if (melebihi.length) return toast.error(`Stok ${melebihi[0].product.nama} tidak cukup untuk barang keluar.`);
    if (bonMasalah.length) return toast.error(bonMasalah[0]);
    if (pelangganKosong) return toast.error("Isi nama pelanggan dulu.");
    // Bon biasa boleh tanpa harga (diisi nanti di Bon / Piutang), jadi tidak ditanya.
    const nol = !faktur && bon ? [] : items.filter((item) => item.jenis === "KELUAR" && !(netOf(item) > 0));
    if (nol.length && !(await confirmDialog(`${nol.length} barang keluar masih Rp 0: ${nol.slice(0, 5).map((item) => item.product.nama).join(", ")}${nol.length > 5 ? ", dan lainnya" : ""}. Tetap simpan?`, { title: "Ada barang tanpa harga", confirmText: "Tetap simpan", cancelText: "Isi harga dulu" }))) return;
    if (!(await draf.cek())) return;
    setBusy(true);
    try {
      const payload = {
          tanggal: new Date(`${tanggal}T${jamSekarang()}+08:00`).toISOString(),
          bon,
          ...(faktur ? { ppnMode, diskon: potong, jatuhTempo: bon ? jatuhTempo : "", penerima: penerima.trim(), hormat: hormat.trim() } : {}),
          items: items.map((item) => ({
            ...(item.custom ? { custom: item.product.nama, satuan: item.product.satuan } : { productId: item.product.id }),
            jenis: item.jenis,
            qty: item.qty,
            isAlt: item.isAlt,
            harga: netOf(item),
            ...(faktur ? { hargaAwal: item.harga, diskonPersen: persen(item.diskon) } : {}),
            catatan: (item.catatan ?? "").trim(),
            tujuan,
            keterangan: ket,
          })),
      };
      // Jam ikut di payload, jadi dibuang dari kunci supaya percobaan ulang tetap memakai token yang sama.
      const key = JSON.stringify({ ...payload, tanggal: tanggal });
      if (attempt.current?.key !== key) attempt.current = { key, token: newRequestToken() };
      const res = (await withTimeout(manualNota({ data: { ...payload, token: attempt.current.token } }))) as { nomor: string };
      attempt.current = null;
      const saved = items;
      if (faktur) {
        setItems([]); setBon(false); setTujuan(""); setKet(""); setDiskon(0); setJatuhTempo(""); setPenerima(""); draf.selesai();
        toast.success(`Faktur ${res.nomor} tersimpan`);
        onSaved?.(res.nomor);
        return;
      }
      toast.success(`Nota ${res.nomor} berhasil disimpan${bon ? " sebagai Bon" : ""}`, {
        description: bon ? "Masuk ke menu Bon / Piutang. Pelunasan dilakukan dari sana." : "Nota tidak dicetak otomatis. Bisa dicetak lewat tombol ini atau nanti dari Riwayat Transaksi.",
        duration: 10000,
        action: { label: "Cetak Nota", onClick: () => printManual(res.nomor, tanggal, saved) },
      });
      setItems([]);
      setBon(false);
    } catch (error) {
      if (isNetworkError(error)) {
        // Memakai token yang sama saat dicoba lagi: aman, server tidak menyimpan dua kali.
        toast.error("Belum ada konfirmasi dari server.", {
          description: "Jaringan bermasalah, nota mungkin sudah tersimpan. Tekan Simpan sekali lagi: aman, tidak akan tercatat dobel.",
          duration: 15000,
        });
      } else {
        toast.error((error as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  const draf = useDraf({
    jenis: "manual", isi: { items, tanggal, tujuan, ket, bon, faktur, ppnMode, diskon, jatuhTempo, penerima, hormat }, ada: items.length > 0,
    pasang: (d) => { setItems(d.items); setTanggal(d.tanggal); setTujuan(d.tujuan); setKet(d.ket); setBon(d.bon); if (faktur) { setPpnMode(d.ppnMode ?? "include"); setDiskon(d.diskon ?? 0); setJatuhTempo(d.jatuhTempo ?? ""); setPenerima(d.penerima ?? ""); setHormat(d.hormat ?? ""); setItems(d.items.map((x) => ({ ...x, jenis: "KELUAR" }))); } },
    kosong: () => { draf.selesai(); resetAll(); },
    judul: (d) => `${d.faktur ? "Faktur · " : ""}${d.tanggal} · ${d.items.length} barang${d.bon ? " · Bon" : ""}`,
    baris: (d) => d.items.map((x) => `${x.jenis} ${x.qty} × ${x.product.nama}${x.catatan?.trim() ? ` (${x.catatan.trim()})` : ""}`),
  });
  if (me.role === "Owner") return <Panel><p>Halaman ini untuk operasional Admin/Kasir. Akun Owner hanya melihat laporan.</p></Panel>;
  if (me.role === "Kasir") return <p>Halaman ini untuk Admin.</p>;

  const totalMasuk = items.filter((row) => row.jenis === "MASUK").length;
  const totalKeluar = items.length - totalMasuk;

  return (
    <div className="space-y-4">
      <Panel>
        {draf.daftar}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">{faktur ? "Buat Faktur Penjualan" : "Nota Mutasi Barang (Masuk/Keluar)"}</h2>
            <p className="mt-1 text-sm text-slate-600">{faktur ? "Pilih pelanggan, isi barang, pilih PPN, lalu simpan. Stok toko langsung berkurang." : "Tambahkan beberapa barang, termasuk Masuk dan Keluar, lalu simpan sebagai satu nota."}</p>
          </div>
          <ExpandGroup align="end"><ExpandButton variant="danger" icon={<RotateCcw />} label="Reset Form" onClick={resetAll} /></ExpandGroup>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-sm text-slate-600">Tanggal Nota<input className={`${inputClass} mt-1 h-12`} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></label>
          <div className="text-sm text-slate-600">
            <label htmlFor="manual-tujuan">{faktur ? "Pelanggan (wajib)" : "Supplier / pelanggan / gudang"}</label>
            <div className="mt-1">
              <PartnerPicker id="manual-tujuan" partners={partners} value={tujuan} onChange={setTujuan} first={jenis === "KELUAR" ? "Pelanggan" : "Supplier"} placeholder={faktur ? "Pilih dari daftar atau ketik nama pelanggan" : "Opsional — pilih dari daftar atau ketik sendiri"} />
            </div>
              {faktur ? <InfoPembeli partners={partners} nama={tujuan} /> : null}
          </div>
          <label className="text-sm text-slate-600">Keterangan<input className={`${inputClass} mt-1 h-12`} placeholder="Opsional" value={ket} onChange={(e) => setKet(e.target.value)} /></label>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4">
        <Panel>
          <h3 className="text-base font-extrabold">{faktur ? "1. Cari barang" : "1. Pilih jenis, lalu cari barang"}</h3>
          {faktur ? null : <>
          <div className="mt-3 grid max-w-xl grid-cols-2 gap-2">
            <button type="button" onClick={() => pilihJenis("MASUK")} className={`h-14 rounded-xl border-2 text-base font-extrabold ${jenis === "MASUK" ? "border-emerald-600 bg-emerald-600 text-white" : "border-line bg-white text-slate-600"}`}>+ MASUK</button>
            <button type="button" onClick={() => pilihJenis("KELUAR")} className={`h-14 rounded-xl border-2 text-base font-extrabold ${jenis === "KELUAR" ? "border-red-600 bg-red-600 text-white" : "border-line bg-white text-slate-600"}`}>− KELUAR</button>
          </div>
          <p className="mt-1 text-xs text-slate-600">Semua barang di nota ikut berjenis <b>{jenis === "MASUK" ? "Masuk" : "Keluar"}</b>. Kalau perlu campuran, klik tombol jenis di baris tertentu; baris itu tidak ikut berubah lagi.</p>
          </>}
          <SearchInput onClear={() => { setQ(""); }} wrapClassName="mt-3"
            ref={searchRef}
            className="h-14 w-full rounded-lg border-2 border-slate-400 bg-white px-3 text-lg font-semibold outline-none focus:border-blue-600"
            placeholder={adaFilter ? "Persempit dengan nama / part number (boleh kosong)" : "Cari nama / part number, lalu Enter"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActiveHit((i) => Math.min(hits.length - 1, i + 1)); if (activeHit >= hits.length - 2) void paging.loadMore(); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActiveHit((i) => Math.max(0, i - 1)); }
              else if (e.key === "Enter" && hits[activeHit]) { e.preventDefault(); addItem(hits[activeHit], e.shiftKey); }
            }}
          />
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1"><MultiFilter allLabel="Semua Kategori" noun="kategori" options={opsi.categories} value={kategori} onChange={(next) => { setKategori(next); setMerek([]); }} /></div>
            <div className="min-w-0 flex-1"><MultiFilter allLabel="Semua Merek" noun="merek" options={opsi.mereks} extraOption={opsi.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={setMerek} /></div>
            {adaFilter ? <button type="button" className="h-11 shrink-0 rounded-lg border border-line bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50" onClick={() => { setKategori([]); setMerek([]); }}>Reset filter</button> : null}
          </div>
          <p className="mt-1 text-xs text-slate-600">Enter = tambah per {hits[activeHit]?.satuan || "satuan dasar"} · Shift+Enter = tambah per {hits[activeHit]?.satuanAlt || "satuan kedua"}.</p>
          <div className="mt-3 max-h-[52vh] min-h-[22vh] overflow-y-auto rounded-lg border-2 border-slate-300 bg-white">
            {!q.trim() && !adaFilter ? <p className="px-3 py-6 text-center text-sm text-slate-600">Hasil pencarian muncul di sini. Pilih kategori / merek di atas untuk menyaring daftar.</p> : null}
            {(q.trim() || adaFilter) && hits.length === 0 ? <p className="px-3 py-6 text-center text-sm text-slate-600">Barang tidak ditemukan.</p> : null}
            {hits.length > 0 ? <p className="sticky top-0 z-10 border-b border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">{paging.total || hits.length} barang ditemukan</p> : null}
            <div className="grid md:grid-cols-2 xl:grid-cols-3">
            {hits.map((item, index) => {
              const dusOk = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
              return (
                <div key={item.id} ref={(el) => { if (el && index === activeHit) el.scrollIntoView({ block: "nearest" }); }} className={`border-b-2 border-slate-300 px-3 py-3 md:border-r-2 ${index === activeHit ? "border-l-8 border-l-blue-600 bg-blue-100" : "border-l-8 border-l-transparent bg-white"}`} onMouseEnter={() => setActiveHit(index)}>
                  <p className="text-lg font-extrabold leading-snug text-slate-900"><Mark text={item.nama} q={q} />{item.merek ? <span className="ml-2 inline-block rounded-md bg-blue-100 px-2 py-0.5 align-middle text-xs font-bold text-blue-800"><Mark text={item.merek} q={q} /></span> : null}{item.kodePajak ? <span className="ml-2 inline-block rounded-md bg-slate-200 px-2 py-0.5 align-middle font-mono text-xs font-bold text-slate-800">[<Mark text={item.kodePajak} q={q} />]</span> : null}</p>
                  {item.kategori ? <p className="mt-0.5 text-xs font-bold uppercase tracking-wide text-slate-600"><Mark text={item.kategori} q={q} /></p> : null}
                  <p className="mt-1 text-sm font-semibold text-slate-700">PN: <Mark text={item.partNumber || item.kode || "-"} q={q} /></p>
                  {item.partNumbersAlt ? <p className="mt-0.5 break-words font-mono text-xs text-slate-600">Alt: <Mark text={item.partNumbersAlt} q={q} /></p> : null}
                  <p className="mt-0.5 text-base font-bold text-slate-900">Stok toko: <span className={item.stok <= 0 ? "text-red-700" : "text-slate-900"}>{item.stok} {item.satuan}</span>{dusOk ? ` · ${Math.floor(item.stok / item.isiSatuanAlt)} ${item.satuanAlt}` : ""}{item.stokGudang != null ? <span className="ml-2 text-sm font-semibold text-violet-800">· Gudang: {item.stokGudang} {item.satuan}</span> : null}</p>
                  <p className="num mt-0.5 text-base font-extrabold text-emerald-700">{rupiah(hargaDefault(item, false))} / {item.satuan}{dusOk ? ` · ${rupiah(hargaDefault(item, true))} / ${item.satuanAlt}` : ""}</p>
                  <div className={`mt-2 grid gap-2 ${dusOk ? "grid-cols-2" : "grid-cols-1"}`}>
                    <button type="button" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-lg bg-slate-800 text-base font-extrabold text-white shadow-sm" onClick={() => addItem(item, false)}><Plus size={18} aria-hidden />Tambah {item.satuan || "Pcs"}</button>
                    {dusOk ? <button type="button" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-lg border-2 border-blue-600 bg-white text-base font-extrabold text-blue-700" onClick={() => addItem(item, true)}><Plus size={18} aria-hidden />Tambah {item.satuanAlt || "Dus"}</button> : null}
                  </div>
                </div>
              );
            })}
            </div>
            <MoreHits paging={paging} count={hits.length} />
          </div>
          <details className="mt-3 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3">
            <summary className="cursor-pointer text-sm font-bold text-slate-900">Barang custom <span className="font-normal text-slate-600">(tidak ada di daftar sparepart) — klik untuk membuka</span></summary>
            <div className="mt-2 grid grid-cols-[1fr_6rem] gap-2">
              <input
                className="h-11 rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-blue-500"
                placeholder="Nama barang / jasa"
                value={customNama}
                onChange={(e) => setCustomNama(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }}
              />
              <input
                className="h-11 rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-blue-500"
                placeholder="Satuan"
                aria-label="Satuan barang custom"
                value={customSatuan}
                onChange={(e) => setCustomSatuan(e.target.value)}
              />
            </div>
            <div className="mt-2 grid grid-cols-[5rem_1fr_1fr] gap-2">
              <label className="block text-[11px] font-semibold text-slate-700">Qty
                <input className="num mt-0.5 h-11 w-full rounded-lg border border-line bg-white px-2 text-center text-sm outline-none focus:border-blue-500" inputMode="numeric" aria-label="Qty barang custom" value={price.qtyText} onFocus={(e) => e.target.select()} onChange={(e) => price.onQty(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
              </label>
              <label className="block text-[11px] font-semibold text-slate-700">Harga / {customSatuan.trim() || "Item"}
                <input className="num mt-0.5 h-11 w-full rounded-lg border border-line bg-white px-2 text-right text-sm outline-none focus:border-blue-500" inputMode="numeric" placeholder="Opsional" aria-label="Harga satuan barang custom" value={price.hargaValue} onChange={(e) => price.onHarga(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
              </label>
              <label className="block text-[11px] font-semibold text-slate-700">Total
                <input className="num mt-0.5 h-11 w-full rounded-lg border border-line bg-white px-2 text-right text-sm outline-none focus:border-blue-500" inputMode="numeric" placeholder="Opsional" aria-label="Total harga barang custom" value={price.totalValue} onChange={(e) => price.onTotal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
              </label>
            </div>
            <p className="mt-1 text-[11px] text-slate-600">Isi salah satu: harga satuan atau total .</p>
            {price.terpecah ? <p className="num mt-1 text-[11px] font-semibold text-amber-800">{price.pecahInfo}</p> : null}
            <button type="button" className="mt-2 h-11 w-full rounded-lg bg-slate-800 text-sm font-bold text-white" onClick={addCustom}>+ Tambah barang custom ({jenis === "MASUK" ? "Masuk" : "Keluar"})</button>
            <p className="mt-1 text-[11px] text-slate-600">Stok tidak berubah. Qty dan harga boleh diubah lagi di tabel nota.</p>
          </details>
        </Panel>

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold">2. Isi Nota <span className="ml-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">{items.length} baris</span>
              {items.length ? <span className="ml-2 text-xs font-medium text-slate-600">{totalMasuk} masuk · {totalKeluar} keluar</span> : null}
            </h3>
            <ExpandGroup align="end"><ExpandButton icon={<Trash2 />} label="Kosongkan Nota" onClick={() => setItems([])} disabled={!items.length} /></ExpandGroup>
          </div>
          {faktur && items.length ? (
            <label className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold">Diskon % untuk semua barang
              <input className="num h-11 w-20 rounded-lg border border-line px-2 text-center" inputMode="decimal" placeholder="0" onChange={(e) => { const diskon = ketikPersen(e.target.value); setItems((prev) => prev.map((row) => ({ ...row, diskon }))); }} />
            </label>
          ) : null}
          <div className="mt-3 overflow-x-auto rounded-lg border border-line">
            <table className="stack-table w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 z-10 bg-slate-200 text-[11px] font-bold tracking-wide text-slate-900 uppercase">
                <tr><th className="w-10 px-2 py-2 text-left">No</th><th className="px-2 py-2">Jenis</th><th className="px-2 py-2 text-left">Barang</th><th className="px-2 py-2">Satuan</th><th className="px-2 py-2">Qty</th><th className="px-2 py-2 text-right">{faktur ? "Harga" : "Harga (opsional)"}</th>{faktur ? <th className="px-2 py-2">Diskon %</th> : null}<th className="px-2 py-2 text-right">Stok setelah</th><th className="w-20"></th></tr>
              </thead>
              <tbody>
                {items.length === 0 ? <tr><td colSpan={faktur ? 9 : 8} className="py-10 text-center text-slate-600">Nota masih kosong. Cari barang di kotak pencarian atas lalu tekan Enter.</td></tr> : items.map((item, index) => {
                  const after = item.custom ? 0 : stokSetelah(item);
                  const bad = !item.custom && item.jenis === "KELUAR" && after < 0;
                  return (
                    <tr key={item.key} className={`border-t border-slate-300 ${bad ? "bg-red-100" : justAdded?.key === item.key ? "bg-yellow-100" : "bg-white"}`}>
                      <td data-label="No" className="px-2 py-2 text-slate-600">{index + 1}</td>
                      <td data-label="Jenis" className="px-2 text-center">
                        <button
                          type="button"
                          title="Klik untuk mengubah Masuk/Keluar"
                          disabled={faktur}
                          className={`h-10 w-24 rounded-lg text-xs font-extrabold text-white ${item.jenis === "MASUK" ? "bg-emerald-600" : "bg-red-600"}`}
                          onClick={() => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, own: true, jenis: row.jenis === "MASUK" ? "KELUAR" : "MASUK", harga: hargaUntuk(row, row.jenis === "MASUK" ? "KELUAR" : "MASUK") } : row)))}
                        >{item.jenis}</button>
                      </td>
                      <td data-label="Barang" className="px-2 py-2"><b className="text-slate-900">{item.product.nama}</b>{item.custom ? <span className="ml-2 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">Custom</span> : null}{item.product.merek ? <span className="ml-2 inline-block rounded-md bg-blue-100 px-1.5 py-0.5 text-[11px] font-bold text-blue-800">{item.product.merek}</span> : null}<span className="block text-sm font-extrabold text-slate-900">{item.product.partNumber || item.product.kode || "-"}</span>{item.product.partNumbersAlt ? <span className="block break-words font-mono text-xs font-bold text-slate-700">Alt: {item.product.partNumbersAlt}</span> : null}<span className="block text-xs text-slate-600">Stok saat ini: {item.product.stok} {item.product.satuan}</span><CatatanBarang className="mt-1.5" name={item.product.nama} value={item.catatan} onChange={(catatan) => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, catatan } : row)))} /></td>
                      <td data-label="Satuan" className="px-2 text-center">
                        {item.product.satuanAlt && item.product.isiSatuanAlt > 0 ? (
                          <select
                            className="h-11 rounded-lg border border-blue-300 bg-blue-50 px-2 text-sm font-bold text-blue-700"
                            value={item.isAlt ? "alt" : "base"}
                            onChange={(e) => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, isAlt: e.target.value === "alt", harga: row.jenis === "MASUK" ? row.harga : hargaDefault(item.product, e.target.value === "alt") } : row)))}
                          >
                            <option value="base">{item.product.satuan}</option>
                            <option value="alt">{item.product.satuanAlt}</option>
                          </select>
                        ) : <span>{item.product.satuan}</span>}
                      </td>
                      <td data-label="Qty" className="px-2">
                        <div className="flex items-center justify-center gap-1">
                          <button type="button" className="h-11 w-11 rounded-lg bg-slate-200 text-lg font-bold" onClick={() => setQty(item.key, item.qty - 1)}>−</button>
                          <input
                            ref={(el) => { qtyRefs.current[item.key] = el; }}
                            className="num h-12 w-20 rounded-lg border border-line text-center text-base"
                            inputMode="numeric"
                            value={item.qty}
                            onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchRef.current?.focus(); } }}
                            onChange={(e) => setQty(item.key, digits(e.target.value))}
                          />
                          <button type="button" className="h-11 w-11 rounded-lg bg-slate-200 text-lg font-bold" onClick={() => setQty(item.key, item.qty + 1)}>+</button>
                        </div>
                        {item.isAlt ? <p className="mt-0.5 text-center text-[11px] text-slate-600">= {item.qty * konvOf(item)} {item.product.satuan}</p> : null}
                      </td>
                      <td data-label="Harga" className="px-2 text-right">
                        <input
                          className="num h-11 w-28 rounded-lg border border-line px-2 text-right text-sm"
                          inputMode="numeric"
                          aria-label={item.jenis === "MASUK" ? "Harga beli satuan" : "Harga satuan"}
                          value={item.harga ? grouped(item.harga) : ""}
                          placeholder={item.jenis === "MASUK" ? "Harga beli" : "0"}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setHarga(item.key, digits(e.target.value))}
                        />
                        <p className="num mt-0.5 text-[11px] text-slate-600">{item.harga ? `= ${rupiah(netOf(item) * item.qty)}` : item.jenis === "MASUK" ? "opsional" : ""}</p>
                      </td>
                      {faktur ? (
                        <td data-label="Diskon %" className="px-2 text-center">
                          <input className="num h-11 w-20 rounded-lg border border-line px-2 text-center text-sm" inputMode="decimal" aria-label={`Diskon persen ${item.product.nama}`} placeholder="0" value={item.diskon ?? ""} onFocus={(e) => e.target.select()} onChange={(e) => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, diskon: ketikPersen(e.target.value) } : row)))} />
                          {persen(item.diskon) > 0 ? <p className="num mt-0.5 text-[11px] text-slate-600">{rupiah(netOf(item))} / {item.isAlt ? item.product.satuanAlt : item.product.satuan}</p> : null}
                        </td>
                      ) : null}
                      <td data-label="Stok setelah" className={`num px-2 text-right font-semibold ${bad ? "text-red-600" : ""}`}>{item.custom ? <span className="text-xs font-medium text-slate-600">Tanpa stok</span> : <>{after} {item.product.satuan}{bad ? <span className="block text-[11px]">Stok tidak cukup</span> : null}</>}</td>
                      <td data-label="" className="px-2 text-right"><ExpandGroup align="end"><ExpandButton variant="danger" icon={<Trash2 />} label="Hapus" onClick={() => setItems((prev) => prev.filter((row) => row.key !== item.key))} /></ExpandGroup></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {items.some((row) => row.jenis === "MASUK" && row.harga > 0) ? <p className="num mt-3 text-right text-sm font-bold">Total nilai barang masuk: {rupiah(items.filter((row) => row.jenis === "MASUK").reduce((sum, row) => sum + row.harga * row.qty, 0))}</p> : null}
          {items.some((row) => row.jenis === "KELUAR") ? <p className="num mt-3 text-right text-sm font-bold">Total nilai barang keluar: {rupiah(items.filter((row) => row.jenis === "KELUAR").reduce((sum, row) => sum + row.harga * row.qty, 0))}</p> : null}
          <p className="mt-3 text-xs text-slate-600">Satuan kedua (Dus/Set/Kg, dst.) mengurangi atau menambah stok sebanyak isinya dalam satuan dasar. Harga boleh dikosongkan. Barang Keluar: otomatis dari harga jual dan ikut dihitung ke pajak. Barang Masuk: harga (harga beli) dicatat di nota ini saja, tidak mengubah harga beli di Daftar Sparepart dan tidak masuk omzet. Nota tidak dicetak otomatis.</p>
          {melebihi.length ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">Ada barang keluar yang melebihi stok. Kurangi jumlahnya sebelum menyimpan.</p> : null}
          {faktur ? (
            <PembayaranFaktur tempo={bon} onTempo={setBon} jatuhTempo={jatuhTempo} onJatuhTempo={setJatuhTempo} tanggal={tanggal} />
          ) : (
          <label className={`mt-3 flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${bon ? "border-amber-500 bg-amber-50" : "border-line bg-white"}`}>
            <input type="checkbox" className="mt-1 h-5 w-5" checked={bon} onChange={(e) => setBon(e.target.checked)} />
            <span className="text-sm">
              <b className="text-slate-900">Catat sebagai Bon (belum dibayar)</b>
              <span className="mt-0.5 block text-xs text-slate-600">Nota masuk ke menu Bon / Piutang atas nama pelanggan di atas, dan dilunasi dari sana. Syarat: semua barang Keluar dan nama pelanggan terisi. Harga boleh dikosongkan dulu, bisa diedit nanti di menu Bon / Piutang.</span>
            </span>
          </label>
          )}
          {bon && bonMasalah.length ? <ul className="mt-2 list-disc rounded-lg bg-amber-50 py-2 pl-7 pr-3 text-sm font-semibold text-amber-800">{bonMasalah.map((m) => <li key={m}>{m}</li>)}</ul> : null}
          {bon && !bonMasalah.length ? <p className="num mt-2 text-right text-sm font-bold text-amber-800">Piutang yang akan dicatat: {rupiah(totalKeluarNilai)}{totalKeluarNilai <= 0 ? " (harga bisa diisi nanti di Bon / Piutang)" : ""}</p> : null}
          {faktur ? (
            <div className="num mt-3 ml-auto max-w-sm space-y-2 rounded-xl border border-line bg-slate-50 p-3 text-sm">
              <div className="flex justify-between"><span>Sub Total</span><b>{rupiah(totalKeluarNilai)}</b></div>
              <label className="flex items-center justify-between gap-3">Diskon nota (Rp)
                <input className="h-11 w-40 rounded-lg border border-line bg-white px-2 text-right" inputMode="numeric" value={diskon ? grouped(diskon) : ""} placeholder="0" onChange={(e) => setDiskon(digits(e.target.value))} />
              </label>
              <label className="flex items-center justify-between gap-3">PPN
                <select className="h-11 rounded-lg border border-line bg-white px-2 text-sm font-bold" value={ppnMode} onChange={(e) => setPpnMode(e.target.value as "none" | "include" | "exclude")}>
                  <option value="none">Tanpa PPN</option>
                  <option value="include">Sudah termasuk di harga (12%)</option>
                  <option value="exclude">Ditambahkan di atas harga (12%)</option>
                </select>
              </label>
              {ppnMode === "none" ? null : <p className="flex justify-between text-xs text-slate-600"><span>PPN 12% [DPP 11/12]</span><span>{rupiah(ppnRp)}</span></p>}
              <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-extrabold"><span>Total</span><span>{rupiah(totalFaktur)}</span></div>
            </div>
          ) : null}
          {faktur ? (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-sm text-slate-600">Diterima oleh<input className={`${inputClass} mt-1 h-12`} placeholder="Nama penerima (opsional)" maxLength={100} value={penerima} onChange={(e) => setPenerima(e.target.value)} /></label>
              <label className="text-sm text-slate-600">Hormat Kami<input className={`${inputClass} mt-1 h-12`} placeholder="Nama penanda tangan (opsional)" maxLength={100} value={hormat} onChange={(e) => setHormat(e.target.value)} /></label>
            </div>
          ) : null}
          {draf.tombol}
          <PrimaryButton className="mt-4 h-14 w-full text-base" disabled={items.length === 0 || busy || melebihi.length > 0 || bonMasalah.length > 0 || pelangganKosong} onClick={() => void simpan()}>{busy ? "Menyimpan..." : faktur ? "Simpan & Cetak Faktur" : bon ? `Simpan sebagai Bon (${items.length} baris)` : `Simpan Nota (${items.length} baris)`}</PrimaryButton>
        </Panel>
      </div>
    </div>
  );
}

const escHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function printManual(nomor: string, tanggal: string, items: Draft[]) {
  const rows = items.map((item) => `<tr><td>${item.jenis}</td><td>${item.product.nama}${(item.catatan ?? "").trim() ? `<br><small><i>Catatan: ${escHtml((item.catatan ?? "").trim())}</i></small>` : ""}</td><td>${item.qty}</td><td>${item.isAlt ? item.product.satuanAlt : item.product.satuan}</td><td style="text-align:right">${item.harga > 0 ? rupiah(item.harga * item.qty) : "-"}</td></tr>`).join("");
  const total = items.reduce((sum, item) => sum + (item.harga > 0 ? item.harga * item.qty : 0), 0);
  try {
    openModernPrint(
      nomor,
      `<div class="doc-title"><div><h2>Nota Transaksi Manual</h2><p>${nomor} · ${tanggal}</p></div></div>
      <table><thead><tr><th>Jenis</th><th>Barang</th><th class="center">Qty</th><th>Satuan</th><th class="right">Nilai</th></tr></thead><tbody>${rows.replace(/style="text-align:right"/g, 'class="right"')}</tbody>${total > 0 ? `<tfoot><tr><td colspan="4" class="right">Total</td><td class="right">${rupiah(total)}</td></tr></tfoot>` : ""}</table>`,
    );
  } catch {
    return;
  }
}
