import { useDraf } from "@/components/shop/draf";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useRef, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { inputClass, Mark, Panel, PrimaryButton } from "@/components/shop/shell";
import { listFilterBarang, listPartners, manualNota, searchProducts } from "@/lib/shop/api";
import { MultiFilter } from "@/components/shop/multi-filter";
import { digits, grouped, rupiah, todayInput } from "@/lib/shop/format";
import { PartnerPicker } from "@/components/shop/partner-picker";
import { MoreHits, useSearchPaging } from "@/lib/shop/search-paging";
import { openModernPrint } from "@/lib/shop/print";
import { useCustomPrice } from "@/lib/shop/custom-price";
import type { Partner, Product } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/manual")({ component: ManualPage });

type Jenis = "MASUK" | "KELUAR";
type Draft = { key: string; product: Product; jenis: Jenis; qty: number; isAlt: boolean; harga: number; own?: boolean; custom?: boolean; varian?: string; catatan?: string };

/** Jam sekarang (WITA) HH:mm:ss, dipakai sebagai jam nota supaya urutan dan jam transaksi sesuai waktu input. */
function jamSekarang() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Makassar", hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}:${get("second")}`;
}

const konvOf = (item: Draft) => (item.isAlt && item.product.isiSatuanAlt > 0 ? item.product.isiSatuanAlt : 1);
const hargaDefault = (product: Product, isAlt: boolean) => (isAlt && product.isiSatuanAlt > 0 ? product.hargaJualAlt : product.hargaJual) || 0; // sama persis dengan Daftar Sparepart/Kasir; harga dus tidak dihitung otomatis
/** Harga baris saat jenisnya berganti: Keluar = harga jual katalog, Masuk = kosong (harga beli opsional, diisi sendiri). */
/** Harga varian (mis. + Air Zuur). Belum diisi (kosong) = pakai harga normal barang supaya tidak terjual Rp 0 tanpa sengaja. */
const hargaVarian = (product: Product, nama: string) => {
  const v = product.varian?.find((x) => x.nama === nama);
  return v && v.harga != null ? v.harga : hargaDefault(product, false);
};
const hargaUntuk = (row: Draft, next: Jenis) => (row.custom ? row.harga : next === "MASUK" ? 0 : row.varian ? hargaVarian(row.product, row.varian) : hargaDefault(row.product, row.isAlt));
const deltaOf = (item: Draft) => (item.jenis === "MASUK" ? 1 : -1) * item.qty * konvOf(item);

function ManualPage() {
  const me = Route.useRouteContext().me;
  const [q, setQ] = usePersistedState("manual:q", "");
  const [hits, setHits] = useState<Product[]>([]);
  const [kategori, setKategori] = usePersistedState<string[]>("manual:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("manual:merek", []);
  const [opsi, setOpsi] = useState<{ categories: string[]; mereks: string[]; adaTanpaMerek: boolean }>({ categories: [], mereks: [], adaTanpaMerek: false });
  const adaFilter = kategori.length > 0 || merek.length > 0;
  const paging = useSearchPaging(q, hits, setHits, { kategori, merek });
  const [activeHit, setActiveHit] = useState(0);
  const [items, setItems] = usePersistedState<Draft[]>("manual:items", []);
  const [tanggal, setTanggal] = usePersistedState("manual:tanggal", todayInput());
  const [jenis, setJenis] = usePersistedState<Jenis>("manual:jenis", "MASUK");
  const [tujuan, setTujuan] = usePersistedState("manual:tujuan", "");
  const [ket, setKet] = usePersistedState("manual:ket", "");
  const [partners, setPartners] = useState<Partner[]>([]);
  const [bon, setBon] = usePersistedState("manual:bon", false);
  const [customNama, setCustomNama] = useState("");
  const [customSatuan, setCustomSatuan] = useState("Item");
  const price = useCustomPrice();
  const [busy, setBusy] = useState(false);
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
    const timer = setTimeout(() => void listFilterBarang({ data: { kategori, q } }).then((res) => { opsiSiap.current = true; setOpsi(res); }).catch(() => undefined), 160);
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

  /** Stok (pcs) suatu barang setelah semua baris nota ini diterapkan. */
  function stokSetelah(product: Product, list = items) {
    return product.stok + list.filter((row) => !row.custom && row.product.id === product.id).reduce((sum, row) => sum + deltaOf(row), 0);
  }
  const melebihi = items.filter((row) => !row.custom && row.jenis === "KELUAR" && stokSetelah(row.product) < 0);

  /** Tombol Masuk/Keluar: baris yang belum diatur sendiri ikut berubah. */
  function pilihJenis(next: Jenis) {
    setJenis(next);
    setItems((prev) => prev.map((row) => (row.own ? row : { ...row, jenis: next, harga: hargaUntuk(row, next) })));
  }

  function addItem(product: Product, isAlt: boolean) {
    if (isAlt && !(product.satuanAlt && product.isiSatuanAlt > 0)) return toast.error("Barang ini tidak punya satuan dus.");
    const same = items.find((row) => row.product.id === product.id && row.jenis === jenis && row.isAlt === isAlt && !row.varian);
    if (same) {
      setItems((prev) => prev.map((row) => (row.key === same.key ? { ...row, qty: row.qty + 1 } : row)));
      setJustAdded({ key: same.key, n: Date.now() });
    } else {
      const key = `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setItems((prev) => [...prev, { key, product, jenis, qty: 1, isAlt, harga: jenis === "MASUK" ? 0 : hargaDefault(product, isAlt) }]);
      setJustAdded({ key, n: Date.now() });
    }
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
  const totalKeluarNilai = items.filter((row) => row.jenis === "KELUAR").reduce((sum, row) => sum + row.harga * row.qty, 0);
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
    setTanggal(todayInput());
  }

  async function simpan() {
    if (melebihi.length) return toast.error(`Stok ${melebihi[0].product.nama} tidak cukup untuk barang keluar.`);
    if (bonMasalah.length) return toast.error(bonMasalah[0]);
    if (!(await draf.cek())) return;
    setBusy(true);
    try {
      const res = (await manualNota({
        data: {
          tanggal: new Date(`${tanggal}T${jamSekarang()}+08:00`).toISOString(),
          bon,
          items: items.map((item) => ({
            ...(item.custom ? { custom: item.product.nama, satuan: item.product.satuan } : { productId: item.product.id }),
            jenis: item.jenis,
            qty: item.qty,
            isAlt: item.isAlt,
            harga: item.harga,
            ...(item.varian ? { varian: item.varian } : {}),
            ...(item.catatan?.trim() ? { catatan: item.catatan.trim() } : {}),
            tujuan,
            keterangan: ket,
          })),
        },
      })) as { nomor: string };
      const saved = items;
      toast.success(`Nota ${res.nomor} berhasil disimpan${bon ? " sebagai Bon" : ""}`, {
        description: bon ? "Masuk ke menu Bon / Piutang. Pelunasan dilakukan dari sana." : "Nota tidak dicetak otomatis. Bisa dicetak lewat tombol ini atau nanti dari Riwayat Transaksi.",
        duration: 10000,
        action: { label: "Cetak Nota", onClick: () => printManual(res.nomor, tanggal, saved) },
      });
      setItems([]);
      setBon(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const draf = useDraf({
    jenis: "manual", isi: { items, tanggal, tujuan, ket, bon }, ada: items.length > 0,
    pasang: (d) => { setItems(d.items); setTanggal(d.tanggal); setTujuan(d.tujuan); setKet(d.ket); setBon(d.bon); },
    kosong: () => { draf.selesai(); resetAll(); },
    judul: (d) => `${d.tanggal} · ${d.items.length} barang${d.bon ? " · Bon" : ""}`,
    baris: (d) => d.items.map((x) => `${x.jenis} ${x.qty} × ${x.product.nama}`),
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
            <h2 className="text-xl font-extrabold">Nota Mutasi Barang (Masuk/Keluar)</h2>
            <p className="mt-1 text-sm text-slate-600">Tambahkan beberapa barang, termasuk Masuk dan Keluar, lalu simpan sebagai satu nota.</p>
          </div>
          <ExpandGroup align="end"><ExpandButton variant="danger" icon={<RotateCcw />} label="Reset Form" onClick={resetAll} /></ExpandGroup>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-sm text-slate-600">Tanggal Nota<input className={`${inputClass} mt-1 h-12`} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></label>
          <div className="text-sm text-slate-600">
            <label htmlFor="manual-tujuan">Supplier / pelanggan / gudang</label>
            <div className="mt-1">
              <PartnerPicker id="manual-tujuan" partners={partners} value={tujuan} onChange={setTujuan} first={jenis === "KELUAR" ? "Pelanggan" : "Supplier"} placeholder="Opsional — pilih dari daftar atau ketik sendiri" />
            </div>
          </div>
          <label className="text-sm text-slate-600">Keterangan<input className={`${inputClass} mt-1 h-12`} placeholder="Opsional" value={ket} onChange={(e) => setKet(e.target.value)} /></label>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4">
        <Panel>
          <h3 className="text-base font-extrabold">1. Pilih jenis, lalu cari barang</h3>
          <div className="mt-3 grid max-w-xl grid-cols-2 gap-2">
            <button type="button" onClick={() => pilihJenis("MASUK")} className={`h-14 rounded-xl border-2 text-base font-extrabold ${jenis === "MASUK" ? "border-emerald-600 bg-emerald-600 text-white" : "border-line bg-white text-slate-600"}`}>+ MASUK</button>
            <button type="button" onClick={() => pilihJenis("KELUAR")} className={`h-14 rounded-xl border-2 text-base font-extrabold ${jenis === "KELUAR" ? "border-red-600 bg-red-600 text-white" : "border-line bg-white text-slate-600"}`}>− KELUAR</button>
          </div>
          <p className="mt-1 text-xs text-slate-600">Semua barang di nota ikut berjenis <b>{jenis === "MASUK" ? "Masuk" : "Keluar"}</b>. Kalau perlu campuran, klik tombol jenis di baris tertentu; baris itu tidak ikut berubah lagi.</p>
          <input
            ref={searchRef}
            className="mt-3 h-14 w-full rounded-lg border-2 border-slate-400 bg-white px-3 text-lg font-semibold outline-none focus:border-blue-600"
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
          <div className="mt-3 overflow-x-auto rounded-lg border border-line">
            <table className="stack-table w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 z-10 bg-slate-200 text-[11px] font-bold tracking-wide text-slate-900 uppercase">
                <tr><th className="w-10 px-2 py-2 text-left">No</th><th className="px-2 py-2">Jenis</th><th className="px-2 py-2 text-left">Barang</th><th className="px-2 py-2">Satuan</th><th className="px-2 py-2">Qty</th><th className="px-2 py-2 text-right">Harga (opsional)</th><th className="px-2 py-2 text-right">Stok setelah</th><th className="w-20"></th></tr>
              </thead>
              <tbody>
                {items.length === 0 ? <tr><td colSpan={8} className="py-10 text-center text-slate-600">Nota masih kosong. Cari barang di kotak pencarian atas lalu tekan Enter.</td></tr> : items.map((item, index) => {
                  const after = item.custom ? 0 : stokSetelah(item.product);
                  const bad = !item.custom && item.jenis === "KELUAR" && after < 0;
                  return (
                    <tr key={item.key} className={`border-t border-slate-300 ${bad ? "bg-red-100" : justAdded?.key === item.key ? "bg-yellow-100" : "bg-white"}`}>
                      <td data-label="No" className="px-2 py-2 text-slate-600">{index + 1}</td>
                      <td data-label="Jenis" className="px-2 text-center">
                        <button
                          type="button"
                          title="Klik untuk mengubah Masuk/Keluar"
                          className={`h-10 w-24 rounded-lg text-xs font-extrabold text-white ${item.jenis === "MASUK" ? "bg-emerald-600" : "bg-red-600"}`}
                          onClick={() => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, own: true, jenis: row.jenis === "MASUK" ? "KELUAR" : "MASUK", harga: hargaUntuk(row, row.jenis === "MASUK" ? "KELUAR" : "MASUK") } : row)))}
                        >{item.jenis}</button>
                      </td>
                      <td data-label="Barang" className="px-2 py-2"><b className="text-slate-900">{item.product.nama}</b>{item.custom ? <span className="ml-2 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">Custom</span> : null}{item.product.merek ? <span className="ml-2 inline-block rounded-md bg-blue-100 px-1.5 py-0.5 text-[11px] font-bold text-blue-800">{item.product.merek}</span> : null}<span className="block text-xs text-slate-600">{item.product.partNumber || item.product.kode} · Stok saat ini: {item.product.stok} {item.product.satuan}</span>{item.varian ? <span className="mt-0.5 inline-block rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">{item.varian}</span> : null}{item.catatan !== undefined ? (
                        <input
                          className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs"
                          placeholder="Catatan barang ini, misalnya: kaca retak"
                          aria-label="Catatan barang"
                          maxLength={200}
                          value={item.catatan}
                          onChange={(e) => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, catatan: e.target.value } : row)))}
                        />
                      ) : (
                        <button type="button" className="mt-1 block text-xs font-bold text-blue-700 underline" onClick={() => setItems((prev) => prev.map((row) => (row.key === item.key ? { ...row, catatan: "" } : row)))}>+ Catatan</button>
                      )}</td>
                      <td data-label="Satuan" className="px-2 text-center">
                        {!item.custom && ((item.product.satuanAlt && item.product.isiSatuanAlt > 0) || (item.product.varian?.length ?? 0) > 0) ? (
                          <select
                            className="h-11 max-w-44 rounded-lg border border-blue-300 bg-blue-50 px-2 text-sm font-bold text-blue-700"
                            aria-label="Satuan atau varian"
                            value={item.varian ? `v:${item.varian}` : item.isAlt ? "alt" : "base"}
                            onChange={(e) => {
                              const v = e.target.value;
                              setItems((prev) => prev.map((row) => {
                                if (row.key !== item.key) return row;
                                if (v.startsWith("v:")) {
                                  const nama = v.slice(2);
                                  return { ...row, isAlt: false, varian: nama, harga: row.jenis === "MASUK" ? row.harga : hargaVarian(item.product, nama) };
                                }
                                const alt = v === "alt";
                                return { ...row, isAlt: alt, varian: undefined, harga: row.jenis === "MASUK" ? row.harga : hargaDefault(item.product, alt) };
                              }));
                            }}
                          >
                            <option value="base">{item.product.satuan}</option>
                            {item.product.satuanAlt && item.product.isiSatuanAlt > 0 ? <option value="alt">{item.product.satuanAlt}</option> : null}
                            {item.product.varian?.map((v) => <option key={v.id} value={`v:${v.nama}`}>{v.nama}{v.harga == null ? " (harga belum diisi)" : ""}</option>)}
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
                        <p className="num mt-0.5 text-[11px] text-slate-600">{item.harga ? `= ${rupiah(item.harga * item.qty)}` : item.jenis === "MASUK" ? "opsional" : ""}</p>
                      </td>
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
          <label className={`mt-3 flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${bon ? "border-amber-500 bg-amber-50" : "border-line bg-white"}`}>
            <input type="checkbox" className="mt-1 h-5 w-5" checked={bon} onChange={(e) => setBon(e.target.checked)} />
            <span className="text-sm">
              <b className="text-slate-900">Catat sebagai Bon (belum dibayar)</b>
              <span className="mt-0.5 block text-xs text-slate-600">Nota masuk ke menu Bon / Piutang atas nama pelanggan di atas, dan dilunasi dari sana. Syarat: semua barang Keluar dan nama pelanggan terisi. Harga boleh dikosongkan dulu, bisa diedit nanti di menu Bon / Piutang.</span>
            </span>
          </label>
          {bon && bonMasalah.length ? <ul className="mt-2 list-disc rounded-lg bg-amber-50 py-2 pl-7 pr-3 text-sm font-semibold text-amber-800">{bonMasalah.map((m) => <li key={m}>{m}</li>)}</ul> : null}
          {bon && !bonMasalah.length ? <p className="num mt-2 text-right text-sm font-bold text-amber-800">Piutang yang akan dicatat: {rupiah(totalKeluarNilai)}{totalKeluarNilai <= 0 ? " (harga bisa diisi nanti di Bon / Piutang)" : ""}</p> : null}
          {draf.tombol}
          <PrimaryButton className="mt-4 h-14 w-full text-base" disabled={items.length === 0 || busy || melebihi.length > 0 || bonMasalah.length > 0} onClick={() => void simpan()}>{busy ? "Menyimpan..." : bon ? `Simpan sebagai Bon (${items.length} baris)` : `Simpan Nota (${items.length} baris)`}</PrimaryButton>
        </Panel>
      </div>
    </div>
  );
}

function printManual(nomor: string, tanggal: string, items: Draft[]) {
  const rows = items.map((item) => `<tr><td>${item.jenis}</td><td>${item.product.nama}${item.varian ? ` (${item.varian})` : ""}</td><td>${item.qty}</td><td>${item.isAlt ? item.product.satuanAlt : item.product.satuan}</td><td style="text-align:right">${item.harga > 0 ? rupiah(item.harga * item.qty) : "-"}</td></tr>`).join("");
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
