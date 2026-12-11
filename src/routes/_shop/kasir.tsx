import { useDraf } from "@/components/shop/draf";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { BadgePercent, CheckCircle2, Info, Plus, RotateCcw, ScanBarcode, Search, Store, Trash2, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { DraftBar, useDialogDraft } from "@/components/shop/draft-ui";
import { toast } from "sonner";
import { AmbilDialog } from "@/components/shop/gudang-dialogs";
import { Field, inputClass, Mark, Panel, PrimaryButton } from "@/components/shop/shell";
import { GUDANG_HINT_CLASS, PindahMenungguTanda, PindahTombol } from "@/components/shop/stock-table";
import { checkout, listFilterBarang, listMasters, listPartners, listShifts, savePartner, saveProduct, searchProducts } from "@/lib/shop/api";
import { digits, grouped, rupiah } from "@/lib/shop/format";
import { useCustomPrice, type CustomLine } from "@/lib/shop/custom-price";
import { printSaleReceipt } from "@/lib/shop/print";
import { MultiFilter } from "@/components/shop/multi-filter";
import { MoreHits, useSearchPaging } from "@/lib/shop/search-paging";
import type { Bank, Partner, Product, Shift } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/kasir")({ component: KasirPage });

type CartLine = {
  key: string;
  productId: number | null;
  nama: string;
  qty: number;
  isAlt: boolean;
  locked: boolean;
  satuan: string;
  satuanBase: string;
  hargaBase: number;
  satuanAlt: string;
  hargaAlt: number;
  isi: number;
  harga: number;
  konv: number;
  stok: number;
  /** Stok di gudang saat barang ditambahkan (info; tidak ikut batas penjualan). */
  gudang?: number;
  kodePajak: string;
  custom?: string;
  /** Varian harga barang ini (mis. Kosongan / + Air Zuur) dan varian yang dipilih di baris ini. Stok tetap dari barang yang sama. */
  varianList?: { id: number; nama: string; harga: number | null }[];
  varian?: string;
};

function KasirPage() {
  const me = Route.useRouteContext().me;
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shiftId, setShiftId] = useState("");
  const [drawers, setDrawers] = useState<Record<string, number>>({});
  const [partners, setPartners] = useState<Partner[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [q, setQ] = usePersistedState("kasir:q", "");
  const [hits, setHits] = useState<Product[]>([]);
  const [kategori, setKategori] = usePersistedState<string[]>("kasir:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("kasir:merek", []);
  const [opsi, setOpsi] = useState<{ categories: string[]; mereks: string[]; adaTanpaMerek: boolean }>({ categories: [], mereks: [], adaTanpaMerek: false });
  const opsiSiap = useRef(false);
  const adaFilter = kategori.length > 0 || merek.length > 0;
  const paging = useSearchPaging(q, hits, setHits, { kategori, merek });
  const [cart, setCart] = usePersistedState<CartLine[]>("kasir:cart", []);
  const [customer, setCustomer] = usePersistedState("kasir:customer", "Umum");
  const [metode, setMetode] = usePersistedState("kasir:metode", "Tunai");
  const [bank, setBank] = usePersistedState("kasir:bank", "");
  const [bayar, setBayar] = usePersistedState("kasir:bayar", "");
  const [diskon, setDiskon] = usePersistedState("kasir:diskon", "");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [ambil, setAmbil] = useState<Product | null>(null);
  const [searchTick, setSearchTick] = useState(0);
  // Tampilan HP: keranjang & pembayaran muncul sebagai panel dari bawah (tampilan saja, alur tidak berubah).
  const [cartOpen, setCartOpen] = useState(false);
  useEffect(() => { if (cart.length === 0) setCartOpen(false); }, [cart.length]);
  const [scanConfirm, setScanConfirm] = useState<{ product: Product; unit: "pcs" | "dus" | null } | null>(null);
  const scanLock = useRef(false);
  // true hanya kalau isi kolom datang dari alat scan (ketikan sangat cepat), tempel, atau kamera.
  // Ketikan manual kasir tidak pernah dianggap scan.
  const scanLike = useRef(false);
  const typing = useRef({ first: 0, last: 0 });

  function onSearchChange(next: string) {
    const now = performance.now();
    const t = typing.current;
    if (next.length <= 1 || now - t.last > 400) t.first = now;
    const added = next.length - q.length;
    const elapsed = now - t.first;
    // alat scan USB mengetik semua karakter dalam hitungan milidetik; ketikan manusia jauh lebih lambat
    scanLike.current = next.length >= 5 && (added >= 5 || elapsed / Math.max(next.length - 1, 1) < 35);
    t.last = now;
    setQ(next);
  }

  useEffect(() => {
    function loadShifts() {
      void listShifts().then((res) => {
        const active = res.shifts.filter((s) => {
          if (s.status !== "AKTIF") return false;
          if (me.role !== "Kasir") return true;
          return s.username === me.username || s.shift === me.shift || s.cashierName === me.name;
        });
        setShifts(active);
        setDrawers(res.drawers);
        setShiftId((prev) => (active.some((s) => s.id === prev) ? prev : active[0]?.id || ""));
      });
    }
    loadShifts();
    const timer = setInterval(() => { if (!document.hidden) loadShifts(); }, 20000);
    const onVisible = () => { if (!document.hidden) loadShifts(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [me.role, me.username, me.shift, me.name]);
  useEffect(() => {
    void listPartners().then(setPartners);
    void listMasters().then((res) => setBanks(res.banks.filter((b) => b.aktif)));
  }, []);

  useEffect(() => {
    if (q.trim().length < 1 && !adaFilter) {
      setHits([]);
      paging.setTotal(0);
      return;
    }
    const timer = setTimeout(() => {
      // Hasil scan barcode selalu dicari tanpa filter supaya barang tidak "hilang" karena filter yang masih aktif.
      void searchProducts({ data: scanLike.current ? { q } : { q, kategori, merek } }).then((res) => {
        // Popup konfirmasi otomatis hanya untuk hasil scan (kode-pcs/dus atau kode/PN persis).
        // Mengetik kode pajak (mis. "S") atau nama barang tidak memicu popup.
        if (res.items[0] && scanLike.current && (res.unit || (res.exact && !/\s/.test(q)))) {
          scanLike.current = false;
          setScanConfirm({ product: res.items[0], unit: res.unit });
          setQ("");
          setHits([]);
          beep();
          return;
        }
        setHits(res.items);
        paging.setTotal(res.total);
      });
    }, /[\s]/.test(q) ? 160 : 40);
    return () => clearTimeout(timer);
  }, [q, searchTick, kategori, merek]);
  // Pilihan merek mengikuti kategori dan kata cari (cari part number -> hanya merek barang itu).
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

  useEffect(() => {
    if (!camera) return;
    scanLock.current = false;
    const reader = new Html5Qrcode("kasir-qr", {
      verbose: false,
      useBarCodeDetectorIfSupported: true,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
    });
    let stopped = false;
    reader
      .start(
        { facingMode: "environment" },
        {
          fps: 30,
          qrbox: { width: 300, height: 180 },
          videoConstraints: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        },
        (value) => {
          if (stopped || scanLock.current) return;
          scanLock.current = true;
          scanLike.current = true;
          setQ(value);
          beep();
          setCamera(false);
        },
        () => undefined,
      )
      .catch(() => {
        toast.error("Kamera tidak bisa dibuka. Ketik kode atau pakai alat scan USB.");
        setCamera(false);
      });
    return () => {
      stopped = true;
      void reader.stop().then(() => reader.clear()).catch(() => undefined);
    };
  }, [camera]);

  /** Total pcs dari satu barang yang sudah ada di keranjang (selain baris `exceptKey`). */
  function usedPcs(productId: number | null, exceptKey = "") {
    if (productId == null) return 0;
    return cart.reduce((sum, item) => (item.productId === productId && item.key !== exceptKey ? sum + item.qty * item.konv : sum), 0);
  }
  /** Jumlah maksimal (dalam satuan baris) yang masih boleh dibeli untuk baris ini. */
  function maxQty(line: CartLine, konv = line.konv) {
    if (line.productId == null) return Number.POSITIVE_INFINITY;
    return Math.floor((line.stok - usedPcs(line.productId, line.key)) / konv);
  }

  function addProduct(product: Product, isAlt: boolean, locked: boolean) {
    if (isAlt && (!product.satuanAlt || product.isiSatuanAlt <= 0)) {
      toast.error("Barang ini tidak punya satuan kedua.");
      return;
    }
    const konvBaru = isAlt ? product.isiSatuanAlt : 1;
    const available = Math.floor((product.stok - usedPcs(product.id)) / konvBaru);
    if (available <= 0) {
      const gudangAda = (product.stokGudang ?? 0) > 0;
      const info = gudangAda ? ` Ada di gudang: ${product.stokGudang} ${product.satuan}${me.canGudang ? ". Ambil dulu dari gudang." : ". Minta petugas gudang memindahkan ke toko."}` : "";
      toast.error((isAlt ? `Stok ${product.satuanAlt} tidak cukup (sudah habis di keranjang).` : `Stok ${product.satuan} habis (sudah habis di keranjang).`) + info);
      return;
    }
    setCart((prev) => [
      ...prev,
      {
        key: `${product.id}-${Date.now()}`,
        productId: product.id,
        nama: product.nama,
        qty: 1,
        isAlt,
        locked,
        satuan: isAlt ? product.satuanAlt : product.satuan,
        satuanBase: product.satuan,
        hargaBase: product.hargaJual,
        satuanAlt: product.satuanAlt,
        hargaAlt: product.hargaJualAlt,
        isi: product.isiSatuanAlt,
        harga: isAlt ? product.hargaJualAlt : product.hargaJual,
        konv: isAlt ? product.isiSatuanAlt : 1,
        stok: product.stok,
        gudang: product.stokGudang ?? 0,
        kodePajak: product.kodePajak,
        varianList: product.varian ?? [],
      },
    ]);
  }

  const subtotal = cart.reduce((sum, line) => sum + line.harga * line.qty, 0);
  const potongan = digits(diskon);
  const total = Math.max(0, subtotal - potongan);
  const bayarNum = digits(bayar);
  const kembalian = metode === "Tunai" ? bayarNum - total : 0;
  const sisaTf = metode === "Split" ? total - bayarNum : 0;

  async function pay() {
    if (!shiftId) return toast.error("Shift belum aktif.");
    if (cart.length === 0) return toast.error("Keranjang kosong.");
    const over = cart.find((line) => line.productId != null && line.qty * line.konv + usedPcs(line.productId, line.key) > line.stok);
    if (over) return toast.error(`Stok ${over.nama} tidak cukup. Tersedia ${over.stok} ${over.satuanBase}.`);
    if (!(await draf.cek())) return;
    setBusy(true);
    try {
      const result = (await checkout({
        data: {
          shiftId,
          customer,
          metode,
          bank,
          bayarTunai: bayarNum,
          diskon: potongan,
          items: cart.map((line) =>
            line.custom
              ? { custom: line.custom, qty: line.qty, harga: line.harga }
              : { productId: line.productId, qty: line.qty, isAlt: line.isAlt, harga: line.harga, ...(line.varian ? { varian: line.varian } : {}) },
          ),
        },
      })) as {
        nomor: string;
        total: number;
        subtotal: number;
        diskon: number;
        bayarTunai: number;
        kembalian: number;
        transfer: number;
        status: string;
        metode: string;
        bank: string;
        customer: string;
        kasir: string;
        lines: Array<{ nama: string; qty: number; satuan: string; harga: number; kodePajak?: string }>;
      };
      draf.selesai();
      printSaleReceipt(result);
      setCart([]);
      setBayar("");
      setBank("");
      setDiskon("");
      setMetode("Tunai");
      toast.success(`Nota ${result.nomor} berhasil disimpan`, { description: `Transaksi kasir dicatat oleh ${me.name || me.role}.` });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  }

  const draf = useDraf({
    jenis: "kasir", isi: { cart, customer, metode, bank, bayar, diskon }, ada: cart.length > 0,
    pasang: (d) => { setCart(d.cart); setCustomer(d.customer); setMetode(d.metode); setBank(d.bank); setBayar(d.bayar); setDiskon(d.diskon); },
    kosong: () => { setCart([]); setCustomer("Umum"); setMetode("Tunai"); setBank(""); setBayar(""); setDiskon(""); },
    judul: (d) => `${d.customer} · ${d.cart.length} barang`,
    baris: (d) => d.cart.map((l) => `${l.qty} × ${l.nama}`),
  });
  if (me.role === "Owner") return <Panel><p>Halaman ini untuk operasional Admin/Kasir. Akun Owner hanya melihat laporan.</p></Panel>;
  return (
    <div className="grid gap-4 pb-24 lg:grid-cols-[minmax(0,1fr)_430px] lg:items-start lg:pb-0 xl:grid-cols-[minmax(0,1fr)_500px]">
      <Panel className="min-w-0">
        {draf.daftar}
        <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate-700" aria-hidden />
        <input
          className={`${inputClass} h-14! rounded-2xl! border! border-slate-200! pl-12! text-base! shadow-sm`}
          placeholder="Ketik nama, part, kategori (oli), atau scan barcode..."
          value={q}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const code = q.trim();
            if (!code) return;
            // Enter pada ketikan manual tidak membuka popup scan; pilih barang dari daftar hasil.
            if (!scanLike.current && !/-(pcs|dus)$/i.test(code)) return;
            void searchProducts({ data: { q: code } }).then((res) => {
              const item = res.items[0];
              if (!item) {
                toast.error("Barcode tidak dikenali.");
                return;
              }
              setScanConfirm({ product: item, unit: res.unit });
              setQ("");
              setHits([]);
              beep();
            }).catch((err: Error) => toast.error(err.message));
          }}
        />
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><MultiFilter allLabel="Semua Kategori" noun="kategori" options={opsi.categories} value={kategori} onChange={setKategori} /></div>
          <div className="min-w-0 flex-1"><MultiFilter allLabel="Semua Merek" noun="merek" options={opsi.mereks} extraOption={opsi.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={setMerek} /></div>
          {adaFilter ? <button type="button" className="h-11 shrink-0 rounded-lg border border-line bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50" onClick={() => { setKategori([]); setMerek([]); }}>Reset filter</button> : null}
        </div>
        {camera ? (
          <div className="relative mt-3 overflow-hidden rounded-lg bg-slate-900">
            <div id="kasir-qr" className="min-h-48 w-full" />
            <button className="absolute top-2 right-2 rounded-lg bg-red-600 px-3 py-1 text-xs font-bold text-white" onClick={() => setCamera(false)}>Tutup Kamera</button>
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          {me.role !== "Kasir" ? (
            <button className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-sm! font-bold text-blue-800 shadow-sm hover:bg-blue-100" onClick={() => setProductOpen(true)}><Plus className="size-5" aria-hidden />Tambah Baru</button>
          ) : null}
          <button className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-purple-200 bg-purple-50 px-4 text-sm! font-bold text-purple-700 shadow-sm hover:bg-purple-100" onClick={() => setCustomOpen(true)}><Wrench className="size-5" aria-hidden />Jasa / Item Custom</button>
          {!camera ? <button className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 text-sm! font-bold text-green-700 shadow-sm hover:bg-green-100" onClick={() => setCamera(true)}><ScanBarcode className="size-5" aria-hidden />Scan Barcode (Kamera)</button> : null}
          <Link to="/retur" className="ml-auto inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-600 shadow-sm hover:bg-red-100"><RotateCcw className="size-5" aria-hidden />Proses Retur/Tukar</Link>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {hits.map((item) => {
            const dusOk = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
            const dusStok = dusOk ? Math.floor(item.stok / item.isiSatuanAlt) : 0;
            const habis = item.stok <= 0;
            return (
              <div key={item.id} className={`flex min-h-36 cursor-pointer flex-col justify-between rounded-xl border p-3.5 text-left ${habis ? "border-red-300 bg-red-50 hover:border-red-500" : "border-slate-200 hover:border-blue-500 hover:bg-blue-50"}`} onClick={() => addProduct(item, false, false)}>
                <div>
                  <p className="line-clamp-3 text-[15px] leading-snug font-bold text-slate-900">
                    <Mark text={item.nama} q={q} />
                  </p>
                  {item.merek || item.kodePajak ? (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {item.merek ? <span className="inline-block rounded bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800"><Mark text={item.merek} q={q} /></span> : null}
                      {item.kodePajak ? <span className="inline-block rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">[<Mark text={item.kodePajak} q={q} />]</span> : null}
                    </div>
                  ) : null}
                  <p className="mt-1.5 text-[13px] font-bold text-slate-700"><Mark text={item.kategori || "-"} q={q} /></p>
                  <p className="font-mono text-[13px] font-semibold text-blue-700">PN: <Mark text={item.partNumber || item.kode || "-"} q={q} /></p>
                  {item.partNumbersAlt ? <p className="font-mono text-[13px] text-blue-600">Alt: <Mark text={item.partNumbersAlt} q={q} /></p> : null}
                </div>
                <div className="mt-2.5 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="btn-tight inline-flex min-h-10! items-center gap-1 bg-slate-900 px-3.5! text-sm! text-white shadow-sm" onClick={() => addProduct(item, false, false)}><Plus size={16} aria-hidden />{item.satuan || "Pcs"}</button>
                  {dusOk ? <button type="button" className="btn-tight inline-flex min-h-10! items-center gap-1 bg-blue-700 px-3.5! text-sm! text-white shadow-sm" onClick={() => addProduct(item, true, false)}><Plus size={16} aria-hidden />{item.satuanAlt || "Dus"}</button> : null}
                  <span className={`ml-auto rounded-full px-2.5 py-1 text-xs font-bold ${habis ? "bg-red-600 text-white" : "bg-emerald-100 text-emerald-800"}`}>{habis ? "HABIS" : "CUKUP"}</span>
                </div>
                {(item.stokGudang ?? 0) > 0 ? (
                  <div className={`mt-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${habis ? GUDANG_HINT_CLASS : "border-slate-200 bg-slate-100 text-slate-600"}`} onClick={(e) => e.stopPropagation()}>
                    <span>{habis ? "Toko habis, ada di gudang" : "Gudang"}: {item.stokGudang} {item.satuan}</span>
                    {habis && me.canGudang ? <PindahTombol item={item} habis onAmbil={setAmbil} /> : habis ? <PindahMenungguTanda item={item} /> : null}
                  </div>
                ) : null}
                <div className="mt-2 flex items-end justify-between gap-2">
                  <span className="text-base font-extrabold text-green-700">
                    {rupiah(item.hargaJual)} / {item.satuan}
                    {dusOk ? <span className="mt-0.5 block text-sm font-bold text-blue-700">{rupiah(item.hargaJualAlt)} / {item.satuanAlt}</span> : null}
                  </span>
                  <span className="text-right text-[13px] font-semibold text-slate-600">Stok: {item.stok} {item.satuan}{dusOk ? ` · ${dusStok} ${item.satuanAlt}` : ""}</span>
                </div>
              </div>
            );
          })}
          <MoreHits paging={paging} count={hits.length} className="col-span-full" />
        </div>
      </Panel>
      <Panel className={`${cartOpen ? "fixed inset-x-0 bottom-0 z-40 flex max-h-[90dvh] overflow-y-auto rounded-b-none! rounded-t-3xl!" : "hidden"} flex-col lg:sticky lg:inset-x-auto lg:top-24 lg:bottom-auto lg:z-auto lg:flex lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:rounded-2xl! overflow-x-hidden p-0! sm:p-0! ${metode === "Bon" ? "ring-2 ring-red-500" : ""}`}>
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-r from-blue-700 to-blue-600 px-5 py-3.5 text-white">
          <span className="flex items-center gap-3 text-base font-extrabold tracking-wide"><span className="grid size-9 place-items-center rounded-xl bg-white/15"><Store className="size-5" aria-hidden /></span>KASIR (SHIFT)</span>
          <span className={`size-3 rounded-full ring-4 ring-white/25 ${shiftId ? "bg-green-400" : "bg-slate-300"}`} aria-hidden />
        </div>
        <div className="px-4 pt-4 pb-4 sm:px-5">
        <div className="mb-3 flex items-center justify-between lg:hidden">
          <span className="text-base font-extrabold">Keranjang &amp; Pembayaran</span>
          <button type="button" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold" onClick={() => setCartOpen(false)}>Tutup</button>
        </div>
        <label className="block">
          <select className={`${inputClass} h-12! font-bold text-blue-700`} value={shiftId} onChange={(e) => setShiftId(e.target.value)} disabled={me.role === "Kasir"}>
            {shifts.length === 0 ? <option value="">Tidak ada shift aktif</option> : null}
            {shifts.map((shift) => (
              <option key={shift.id} value={shift.id}>{shift.shift} · {shift.cashierName}</option>
            ))}
          </select>
        </label>
        <p className={`mt-3 flex items-start gap-3 rounded-xl border px-3 py-2.5 text-xs leading-snug ${shiftId ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-white ${shiftId ? "bg-emerald-500" : "bg-amber-500"}`}><Info className="size-4" aria-hidden /></span>
          <span>{shiftId
            ? `Terhubung ke laci ${shifts.find((s) => s.id === shiftId)?.shift || "shift"}. Penjualan ${me.role === "Kasir" ? "kasir" : "admin"} masuk ke kas shift ini. Kas laci ${rupiah(drawers[shiftId] ?? 0)}.`
            : "Shift belum terhubung. Admin harus membuka shift untuk akun kasir ini dulu."}</span>
        </p>
        <div className="mt-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-extrabold text-blue-950">Keranjang Belanja{cart.length > 0 ? <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-sm font-extrabold text-blue-700">{cart.length} item</span> : null}</h3>
          <button className="rounded-xl border border-blue-900 bg-white px-4 text-sm! font-bold text-blue-950 hover:bg-slate-50" onClick={() => setCart([])}>Kosongkan</button>
        </div>
        <div className="mt-3">
          <Field label="Pelanggan">
            <select className={inputClass} value={customer} onChange={(e) => {
              if (e.target.value === "__new__") {
                setPartnerOpen(true);
                setCustomer("Umum");
                return;
              }
              setCustomer(e.target.value);
            }}>
              <option value="Umum">Umum / Cash</option>
              <optgroup label="Pelanggan">
                {partners.filter((partner) => partner.tipe === "Pelanggan").map((partner) => <option key={partner.id} value={partner.nama}>{partner.nama}</option>)}
              </optgroup>
              <option value="__new__">+ Tambah Pelanggan Baru...</option>
            </select>
          </Field>
        </div>
        <ul className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 xl:max-h-[26rem]">
          {cart.length === 0 ? <li className="p-5 text-center text-sm text-slate-500">Keranjang kosong</li> : null}
          {cart.map((line, lineNo) => (
            <li key={line.key} className="row-hover-flat border-b border-slate-200 bg-white p-3.5">
              <div className="flex items-start justify-between gap-2.5">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-blue-600 text-sm font-black text-white" aria-label={`Item nomor ${lineNo + 1}`}>{lineNo + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-base leading-snug font-bold text-slate-900">{line.nama}{line.varian ? <span className="ml-2 inline-block rounded-md bg-emerald-100 px-1.5 py-0.5 align-middle text-[11px] font-bold text-emerald-800">{line.varian}</span> : null}</p>
                  {line.kodePajak ? <span className="mt-1 inline-block rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">[{line.kodePajak}]</span> : null}
                  {!line.custom && !line.locked && (line.satuanAlt || (line.varianList?.length ?? 0) > 0) ? (
                    <select
                      className="mt-1.5 block h-9 max-w-full rounded-lg border border-blue-300 bg-blue-50 px-2 text-sm font-bold text-blue-700"
                      aria-label="Satuan atau varian"
                      value={line.varian ? `v:${line.varian}` : line.isAlt ? "alt" : "base"}
                      onChange={(e) => {
                        const pilih = e.target.value;
                        const varianNama = pilih.startsWith("v:") ? pilih.slice(2) : "";
                        const isAlt = pilih === "alt";
                        const maxBaru = maxQty(line, isAlt ? line.isi : 1);
                        if (maxBaru < 1) {
                          toast.error(`Stok ${isAlt ? line.satuanAlt : line.satuanBase} tidak cukup.`);
                          return;
                        }
                        if (line.qty > maxBaru) toast.error(`Stok hanya cukup ${maxBaru} ${isAlt ? line.satuanAlt : line.satuanBase}, jumlah disesuaikan.`);
                        if (varianNama) {
                          const v = line.varianList?.find((x) => x.nama === varianNama);
                          // Harga varian belum diisi: pakai harga normal supaya tidak terjual Rp 0 tanpa sengaja.
                          if (v && v.harga == null) toast.warning(`Harga "${varianNama}" belum diisi, memakai harga normal. Ubah harganya bila perlu.`);
                          setCart((prev) => prev.map((item) => item.key === line.key ? { ...item, qty: Math.min(item.qty, maxBaru), isAlt: false, varian: varianNama, satuan: item.satuanBase, harga: v && v.harga != null ? v.harga : item.hargaBase, konv: 1 } : item));
                          return;
                        }
                        setCart((prev) => prev.map((item) => item.key === line.key ? { ...item, qty: Math.min(item.qty, maxBaru), isAlt, varian: undefined, satuan: isAlt ? item.satuanAlt : item.satuanBase, harga: isAlt ? item.hargaAlt : item.hargaBase, konv: isAlt ? item.isi : 1 } : item));
                      }}
                    >
                      <option value="base">{line.satuanBase}</option>
                      {line.satuanAlt ? <option value="alt">{line.satuanAlt}</option> : null}
                      {line.varianList?.map((v) => <option key={v.id} value={`v:${v.nama}`}>{v.nama}{v.harga == null ? " (harga belum diisi)" : ""}</option>)}
                    </select>
                  ) : <p className="mt-1 text-sm font-bold text-indigo-700">{line.satuan}{line.isAlt ? ` · 1 ${line.satuan} = ${line.isi} ${line.satuanBase}` : ""}</p>}
                  <p className="mt-1 text-[13px] text-slate-600">Stok berkurang {line.qty * line.konv} {line.satuanBase}</p>
                  {line.productId != null ? (
                    maxQty(line) <= line.qty
                      ? <p className="mt-0.5 text-[13px] font-bold text-red-600">Stok mentok: maksimal {Math.max(0, maxQty(line))} {line.satuan}{(line.gudang ?? 0) > 0 ? ` · ada di gudang ${line.gudang} ${line.satuanBase}` : ""}</p>
                      : null
                  ) : null}
                </div>
                <button aria-label="Hapus" className="grid size-10 shrink-0 place-items-center rounded-lg text-red-500 hover:bg-red-50" onClick={() => setCart((prev) => prev.filter((item) => item.key !== line.key))}><Trash2 className="size-5" /></button>
              </div>
              <div className="mt-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-1.5">
                  <button className="qty-btn w-11! min-h-11! bg-slate-200 text-xl!" onClick={() => setCart((prev) => prev.map((item) => item.key === line.key ? { ...item, qty: Math.max(1, item.qty - 1) } : item))}>-</button>
                  <input className="num h-11 w-16 rounded-lg border border-slate-300 text-center text-lg font-bold" value={line.qty} onChange={(e) => {
                    let qty = Math.max(1, Number(e.target.value) || 1);
                    const max = maxQty(line);
                    if (qty > max) {
                      toast.error(`Stok tidak cukup. Maksimal ${Math.max(1, max)} ${line.satuan}.`);
                      qty = Math.max(1, max);
                    }
                    setCart((prev) => prev.map((item) => (item.key === line.key ? { ...item, qty } : item)));
                  }} />
                  <button className="qty-btn w-11! min-h-11! bg-slate-200 text-xl!" onClick={() => {
                    const max = maxQty(line);
                    if (line.qty + 1 > max) {
                      toast.error(`Stok tidak cukup. Maksimal ${Math.max(0, max)} ${line.satuan}.`);
                      return;
                    }
                    setCart((prev) => prev.map((item) => item.key === line.key ? { ...item, qty: item.qty + 1 } : item));
                  }}>+</button>
                </div>
                <label className="text-xs font-semibold text-slate-600">
                  Harga {line.satuan}
                  <input className="num mt-0.5 block h-11 w-36 rounded-lg border border-slate-300 px-2 text-right text-base font-bold text-slate-900" inputMode="numeric" value={grouped(line.harga)} onChange={(e) => {
                    const harga = digits(e.target.value);
                    setCart((prev) => prev.map((item) => (item.key === line.key ? { ...item, harga } : item)));
                  }} />
                </label>
                <span className="num w-full text-right text-lg font-black text-slate-900">{rupiah(line.harga * line.qty)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-3 border-t border-slate-200 pt-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Metode Pembayaran</p>
              <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-sm! font-bold text-slate-800 shadow-sm hover:bg-slate-50" onClick={() => { setMetode("Tunai"); setBayar(""); setBank(""); setDiskon(""); }}><RotateCcw className="size-4" aria-hidden />Reset</button>
            </div>
            <div className="mb-3 grid grid-cols-4 gap-2">
              {([
                ["Tunai", "bg-green-600"],
                ["Transfer", "bg-blue-500"],
                ["Split", "bg-indigo-500"],
                ["Bon", "bg-red-500"],
              ] as const).map(([item, color]) => (
                <button key={item} className={`rounded-xl py-3 text-sm! font-bold ${metode === item ? `${color} text-white shadow-md` : "border border-slate-200 bg-white text-slate-700 shadow-sm"}`} onClick={() => setMetode(item)}>{item}</button>
              ))}
            </div>
            {metode === "Tunai" ? (
              <div className="space-y-2">
                <Field label="Uang Diterima (Tunai)">
                  <input className={`${inputClass} num text-right font-bold text-green-600`} inputMode="numeric" value={bayar} onChange={(e) => setBayar(grouped(digits(e.target.value)))} />
                </Field>
                <div className="flex gap-2">
                  <button type="button" className="flex-1 rounded-xl bg-slate-200/80 py-3 text-sm! font-bold text-slate-800 hover:bg-slate-200" onClick={() => setBayar(grouped(total))}>Uang Pas</button>
                  {[50000, 100000, 200000].map((nominal) => (
                    <button key={nominal} type="button" className="flex-1 rounded-xl bg-slate-200/80 py-3 text-sm! font-bold text-slate-800 hover:bg-slate-200" onClick={() => setBayar(grouped(nominal))}>{nominal / 1000}K</button>
                  ))}
                </div>
                <div className="flex justify-between rounded-xl border border-green-100 bg-green-50 px-3 py-2.5 text-sm">
                  <span className="font-medium text-green-600">Kembalian:</span>
                  <span className="num font-bold text-green-700">{rupiah(Math.max(kembalian, 0))}</span>
                </div>
              </div>
            ) : null}
            {metode === "Transfer" ? (
              <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
                <p className="mb-2 text-center font-bold">Pembayaran Transfer dianggap Lunas</p>
                <Field label="Bank / Rekening Tujuan">
                  <select className={inputClass} value={bank} onChange={(e) => setBank(e.target.value)}>
                    <option value="">Pilih Bank / Rekening</option>
                    {banks.map((item) => <option key={item.id} value={item.nama}>{item.nama}</option>)}
                  </select>
                </Field>
              </div>
            ) : null}
            {metode === "Split" ? (
              <div className="space-y-2">
                <Field label="Uang Tunai Diberikan">
                  <input className={`${inputClass} num text-right font-bold text-green-600`} inputMode="numeric" value={bayar} onChange={(e) => setBayar(grouped(digits(e.target.value)))} />
                </Field>
                <div className="flex justify-between rounded-lg border border-indigo-100 bg-indigo-50 p-2 text-sm">
                  <span className="font-medium text-indigo-600">Sisa dibayar Transfer:</span>
                  <span className="num font-bold text-indigo-700">{rupiah(Math.max(sisaTf, 0))}</span>
                </div>
                <Field label="Bank / Rekening Transfer">
                  <select className={inputClass} value={bank} onChange={(e) => setBank(e.target.value)}>
                    <option value="">Pilih Bank / Rekening</option>
                    {banks.map((item) => <option key={item.id} value={item.nama}>{item.nama}</option>)}
                  </select>
                </Field>
              </div>
            ) : null}
            {metode === "Bon" ? <div className="rounded-lg border border-red-100 bg-red-50 p-3 text-center text-xs font-medium text-red-700">Transaksi ini akan tercatat sebagai HUTANG (Bon).</div> : null}
          </div>
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Total Item: <b className="text-slate-800">{cart.reduce((sum, line) => sum + line.qty, 0)}</b></span>
              <span>Subtotal: <b className="num">{rupiah(subtotal)}</b></span>
            </div>
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
              <BadgePercent className="size-5 shrink-0 text-slate-500" aria-hidden />
              <span className="shrink-0 font-medium text-slate-600">Diskon (Rp)</span>
              <input className="num min-w-0 flex-1 bg-transparent text-right font-bold text-red-600 outline-none" inputMode="numeric" value={diskon} onChange={(e) => setDiskon(grouped(digits(e.target.value)))} />
            </label>
          </div>
          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-4 backdrop-blur sm:-mx-5 sm:-mb-4 sm:px-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-base font-extrabold text-blue-950">Total Bayar</span>
              <span className="num text-3xl font-extrabold text-red-600">{rupiah(total)}</span>
            </div>
            {draf.tombol}
            <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-500 p-4 text-base! font-bold text-white shadow-md hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || !shiftId || cart.length === 0 || (metode === "Tunai" && bayarNum < total) || (metode === "Split" && (bayarNum <= 0 || bayarNum >= total || !bank)) || (metode === "Transfer" && !bank) || (metode === "Bon" && customer === "Umum")} onClick={() => void pay()}>
            <CheckCircle2 className="size-5" aria-hidden />{busy ? "Menyimpan..." : metode === "Bon" ? "Simpan Bon (Hutang)" : "Proses Bayar & Simpan"}
          </button>
          </div>
        </div>
        </div>
      </Panel>
      {cartOpen ? <div className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden" onClick={() => setCartOpen(false)} /> : null}
      {!cartOpen && cart.length > 0 ? (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900 py-1.5 pr-1.5 pl-4 text-white">
            <span className="text-sm font-semibold">{cart.reduce((sum, line) => sum + line.qty, 0)} item · {rupiah(total)}</span>
            <button type="button" onClick={() => setCartOpen(true)} className="bg-white px-6 text-sm font-extrabold text-slate-900">Bayar</button>
          </div>
        </div>
      ) : null}
      {customOpen ? (
        <CustomItem
          onClose={() => setCustomOpen(false)}
          onAdd={(nama, lines, satuan) => {
            const stamp = Date.now();
            setCart((prev) => [...prev, ...lines.map((line, i) => ({ key: `c-${stamp}-${i}`, productId: null, nama, qty: line.qty, isAlt: false, locked: true, satuan, satuanBase: satuan, hargaBase: line.harga, satuanAlt: "", hargaAlt: 0, isi: 1, harga: line.harga, konv: 1, stok: 0, kodePajak: "", custom: nama }))]);
            setCustomOpen(false);
          }}
        />
      ) : null}
      {partnerOpen ? (
        <QuickPartner
          onClose={() => setPartnerOpen(false)}
          onSave={(nama) => {
            setCustomer(nama);
            setPartnerOpen(false);
            void listPartners().then(setPartners);
          }}
        />
      ) : null}
      {ambil ? (
        <AmbilDialog
          item={{
            productId: ambil.id, kode: ambil.kode, partNumber: ambil.partNumber, partNumbersAlt: ambil.partNumbersAlt, nama: ambil.nama,
            kategori: ambil.kategori, merek: ambil.merek, kodePajak: ambil.kodePajak, satuan: ambil.satuan, satuanAlt: ambil.satuanAlt,
            isiSatuanAlt: ambil.isiSatuanAlt, stokGudang: ambil.stokGudang ?? 0, stokToko: ambil.stok, hargaJual: ambil.hargaJual, hargaJualAlt: ambil.hargaJualAlt, stokMin: ambil.stokMin, opnamePada: null, opnameSelisih: null,
          }}
          onClose={() => setAmbil(null)}
          onDone={() => {
            const pid = ambil.id;
            setAmbil(null);
            setSearchTick((n) => n + 1);
            // Stok di baris keranjang ikut disegarkan supaya batas jumlahnya sesuai stok toko yang baru.
            void searchProducts({ data: { q: ambil.partNumber || ambil.kode || ambil.nama, limit: 200 } })
              .then((res) => {
                const fresh = res.items.find((p) => p.id === pid);
                if (fresh) setCart((prev) => prev.map((line) => (line.productId === pid ? { ...line, stok: fresh.stok, gudang: fresh.stokGudang ?? 0 } : line)));
              })
              .catch(() => undefined);
          }}
        />
      ) : null}
      {productOpen ? <QuickProduct onClose={() => setProductOpen(false)} onSaved={() => { setProductOpen(false); toast.success("Barang baru berhasil ditambahkan"); }} /> : null}
      {scanConfirm ? (
        <ScanConfirm
          product={scanConfirm.product}
          unit={scanConfirm.unit}
          onCancel={() => setScanConfirm(null)}
          onOk={(isAlt) => {
            addProduct(scanConfirm.product, isAlt, true);
            setScanConfirm(null);
          }}
        />
      ) : null}
    </div>
  );
}

function CustomItem({ onClose, onAdd }: { onClose: () => void; onAdd: (nama: string, lines: CustomLine[], satuan: string) => void }) {
  // Isian tersimpan otomatis sebagai draf: aman kalau dialog ditutup, halaman dimuat ulang, atau listrik mati.
  const draft = useDialogDraft("kasir:draft:custom", { nama: "", satuan: "Item" });
  const [nama, setNama] = draft.field("nama");
  const [satuan, setSatuan] = draft.field("satuan");
  const price = useCustomPrice("kasir:draft:custom-harga");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
      <form
        className="w-full max-w-sm rounded-2xl bg-panel p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!nama.trim()) { toast.error("Isi nama dulu."); return; }
          onAdd(nama.trim(), price.lines, satuan.trim() || "Item");
          draft.clear();
          price.draft.clear();
        }}
      >
        <h3 className="font-semibold">Item jasa / custom</h3>
        <DraftBar className="mt-2" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={() => { draft.discard(); price.draft.discard(); }} />
        <div className="mt-3 space-y-3">
          <input className={inputClass} placeholder="Nama (misal: Karet seal)" value={nama} onChange={(e) => setNama(e.target.value)} autoFocus />
          <div className="grid grid-cols-[5.5rem_1fr] gap-2">
            <label className="block text-xs font-semibold text-slate-700">Qty
              <input className={`${inputClass} num mt-0.5 text-center`} inputMode="numeric" value={price.qtyText} onFocus={(e) => e.target.select()} onChange={(e) => price.onQty(e.target.value)} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">Satuan
              <input className={`${inputClass} mt-0.5`} placeholder="Item / Pcs" value={satuan} onChange={(e) => setSatuan(e.target.value)} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-slate-700">Harga per {satuan.trim() || "Item"}
              <input className={`${inputClass} num mt-0.5 text-right`} placeholder="Opsional" inputMode="numeric" value={price.hargaValue} onChange={(e) => price.onHarga(e.target.value)} />
            </label>
            <label className="block text-xs font-semibold text-slate-700">Total
              <input className={`${inputClass} num mt-0.5 text-right`} placeholder="Opsional" inputMode="numeric" value={price.totalValue} onChange={(e) => price.onTotal(e.target.value)} />
            </label>
          </div>
          <p className="text-[11px] text-slate-600">Isi salah satu: harga satuan atau total .</p>
          {price.terpecah ? <p className="num text-xs font-semibold text-amber-800">{price.pecahInfo}</p> : null}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="h-11 px-3" onClick={onClose}>Batal</button>
          <PrimaryButton type="submit">Tambah</PrimaryButton>
        </div>
      </form>
    </div>
  );
}

function QuickPartner({ onClose, onSave }: { onClose: () => void; onSave: (nama: string) => void }) {
  const draft = useDialogDraft("kasir:draft:pelanggan", { nama: "", telp: "" });
  const [nama, setNama] = draft.field("nama");
  const [telp, setTelp] = draft.field("telp");
  const [busyForm, setBusyForm] = useState(false);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
      <form className="w-full max-w-sm rounded-2xl bg-panel p-4" onSubmit={(e) => {
        e.preventDefault();
        if (!nama.trim()) return;
        setBusyForm(true);
        void savePartner({ data: { nama: nama.trim(), tipe: "Pelanggan", telp, alamat: "" } })
          .then(() => { draft.clear(); onSave(nama.trim()); })
          .catch((error: Error) => toast.error(error.message))
          .finally(() => setBusyForm(false));
      }}>
        <h3 className="font-semibold">Pelanggan baru</h3>
        <DraftBar className="mt-2" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <div className="mt-3 space-y-3">
          <input className={inputClass} placeholder="Nama pelanggan" value={nama} onChange={(e) => setNama(e.target.value)} />
          <input className={inputClass} placeholder="Telepon" value={telp} onChange={(e) => setTelp(e.target.value)} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="h-11 px-3" onClick={onClose}>Batal</button>
          <PrimaryButton type="submit" disabled={busyForm}>Simpan</PrimaryButton>
        </div>
      </form>
    </div>
  );
}

function QuickProduct({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const draft = useDialogDraft("kasir:draft:barang-baru", { nama: "", part: "", kategori: "SPAREPART", harga: "", stok: "0" });
  const [nama, setNama] = draft.field("nama");
  const [part, setPart] = draft.field("part");
  const [kategori, setKategori] = draft.field("kategori");
  const [harga, setHarga] = draft.field("harga");
  const [stok, setStok] = draft.field("stok");
  const [busyForm, setBusyForm] = useState(false);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
      <form className="w-full max-w-sm rounded-2xl bg-panel p-4" onSubmit={(e) => {
        e.preventDefault();
        setBusyForm(true);
        void saveProduct({
          data: {
            partNumber: part, partNumbersAlt: "", nama, kategori, merek: "", satuan: "Pcs", stokMin: 0,
            stok: Number(stok) || 0, hargaBeli: 0, hargaJual: digits(harga), satuanAlt: "", isiSatuanAlt: 0,
            hargaJualAlt: 0, pajakStatus: "Non Pajak", kodePajak: "", keterangan: "",
          },
        }).then(() => { draft.clear(); onSaved(); }).catch((error: Error) => toast.error(error.message)).finally(() => setBusyForm(false));
      }}>
        <h3 className="font-semibold">Barang baru</h3>
        <DraftBar className="mt-2" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <p className="mt-1 text-xs text-muted">Satuan kedua dan harga beli bisa dilengkapi nanti di Daftar Sparepart.</p>
        <div className="mt-3 space-y-3">
          <input className={inputClass} placeholder="Nama barang" value={nama} onChange={(e) => setNama(e.target.value)} />
          <input className={inputClass} placeholder="Part number" value={part} onChange={(e) => setPart(e.target.value)} />
          <input className={inputClass} placeholder="Kategori, contoh Oli" value={kategori} onChange={(e) => setKategori(e.target.value)} />
          <input className={`${inputClass} num`} placeholder="Harga jual" inputMode="numeric" value={harga} onChange={(e) => setHarga(grouped(digits(e.target.value)))} />
          <input className={`${inputClass} num`} placeholder="Stok awal" inputMode="numeric" value={stok} onChange={(e) => setStok(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="h-11 px-3" onClick={onClose}>Batal</button>
          <PrimaryButton type="submit" disabled={busyForm}>Simpan</PrimaryButton>
        </div>
      </form>
    </div>
  );
}

function ScanConfirm({ product, unit, onCancel, onOk }: { product: Product; unit: "pcs" | "dus" | null; onCancel: () => void; onOk: (isAlt: boolean) => void }) {
  const dusOk = Boolean(product.satuanAlt && product.isiSatuanAlt > 0);
  const [mode, setMode] = useState<"pcs" | "dus">(unit === "dus" && dusOk ? "dus" : "pcs");
  const dusStok = dusOk ? Math.floor(product.stok / product.isiSatuanAlt) : 0;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-panel p-4">
        <p className="text-xs font-bold tracking-wide text-muted uppercase">Cek barang sebelum masuk keranjang</p>
        <h3 className="mt-1 text-lg font-extrabold">{product.nama}</h3>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-amber-100 px-2 py-1 font-bold text-amber-800">{product.kategori || "Tanpa kategori"}</span>
          {product.merek ? <span className="rounded-full bg-slate-100 px-2 py-1 font-bold">{product.merek}</span> : null}
          {product.kodePajak ? <span className="rounded-full bg-slate-200 px-2 py-1 font-mono font-bold text-slate-800">[{product.kodePajak}]</span> : null}
        </div>
        <p className="mt-2 font-mono text-xs text-blue-700">PN: {product.partNumber || product.kode || "-"}</p>
        <p className="mt-1 text-sm">Stok: {product.stok} {product.satuan}{dusOk ? ` · ${dusStok} ${product.satuanAlt}` : ""}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className={`rounded-xl border-2 p-3 text-left ${mode === "pcs" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200"}`} onClick={() => setMode("pcs")}>
            <b>{product.satuan || "Pcs"}</b>
            <span className="mt-1 block text-sm">{rupiah(product.hargaJual)} / {product.satuan}</span>
          </button>
          <button type="button" className={`rounded-xl border-2 p-3 text-left disabled:opacity-40 ${mode === "dus" ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200"}`} disabled={!dusOk} onClick={() => setMode("dus")}>
            <b>{product.satuanAlt || "Dus"}</b>
            <span className="mt-1 block text-sm">{dusOk ? `${rupiah(product.hargaJualAlt)} · isi ${product.isiSatuanAlt} ${product.satuan}` : "Tidak ada satuan kedua"}</span>
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className="rounded-xl border border-slate-300 py-3 font-bold" onClick={onCancel}>Batal</button>
          <button type="button" className="rounded-xl bg-green-600 py-3 font-bold text-white" onClick={() => onOk(mode === "dus")}>Lanjut</button>
        </div>
      </div>
    </div>
  );
}

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    /* ignore */
  }
}

