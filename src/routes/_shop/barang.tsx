import { confirmDialog } from "@/lib/confirm";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { StockTable } from "@/components/shop/stock-table";
import { AmbilProdukDialog } from "@/components/shop/gudang-dialogs";
import { ProductDetailModal } from "@/components/shop/product-detail";
import { Barcode, Download, Eye, History, Pencil, Plus, RefreshCw, RotateCcw, Trash2, Truck, Upload, X } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useRef, useState } from "react";
import { useClampPage, usePersistedPage, usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { MultiFilter } from "@/components/shop/multi-filter";
import { SortPicker, hideCategoryHeaders, groupsByMerek, DEFAULT_SORTS } from "@/components/shop/sort-picker";
import { Field, inputClass, Panel, PrimaryButton } from "@/components/shop/shell";
import { InfoBanner, NumberPager, SearchField } from "@/components/shop/page-ui";
import { deleteProduct, exportProducts, getLabelBarcode, importProducts, listPriceHistory, listProductSuppliers, listProducts, listVarianMaster, saveProduct } from "@/lib/shop/api";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { digits, grouped, packFromName, rupiah } from "@/lib/shop/format";
import { buildSheetChanges, type SheetChanges } from "@/lib/shop/sheet-export";
import { SheetSyncDialog } from "@/components/shop/sheet-sync-dialog";
import { LABEL_DEFAULTS, cleanLabelOptions, labelAdaIsi, labelStyleCss, type LabelFields, type LabelOptions } from "@/lib/shop/label-settings";
import { shopBrand } from "@/lib/shop/print";
import type { Product } from "@/lib/shop/types";
import { draftChanges } from "@/lib/shop/barang-draft";

export const Route = createFileRoute("/_shop/barang")({ component: BarangPage });

const empty = {
  id: null as number | null,
  partNumber: "",
  partNumbersAlt: "",
  nama: "",
  kategori: "SPAREPART",
  merek: "",
  satuan: "Pcs",
  stokMin: 0,
  stok: 0,
  hargaBeli: 0,
  hargaJual: 0,
  satuanAlt: "",
  isiSatuanAlt: 0,
  hargaJualAlt: 0,
  pajakStatus: "Non Pajak",
  kodePajak: "",
  keterangan: "",
  /** Harga varian per id varian (teks angka, "" = belum diisi). Kolomnya muncul sesuai kategori yang dicentang di Pengaturan. */
  varianHarga: {} as Record<string, string>,
};

type VarianMasterRow = Awaited<ReturnType<typeof listVarianMaster>>["items"][number];
const varianHargaOf = (item: Product) => Object.fromEntries((item.varian ?? []).map((v) => [String(v.id), v.harga == null ? "" : String(v.harga)]));

function BarangPage() {
  const me = Route.useRouteContext().me;
  const navigate = useNavigate();
  const canEdit = me.role === "Admin";
  // Staf (pengecek barang): hanya melihat daftar; klik baris / tombol Detail membuka rincian tanpa bisa mengubah apa pun.
  const isStaf = me.role === "Staf";
  const [detail, setDetail] = useState<Product | null>(null);
  const [ambil, setAmbil] = useState<Product | null>(null);
  const [q, setQ] = usePersistedState("barang:q", "");
  // Staf langsung masuk ke halaman ini (bukan Dashboard), jadi notifikasi "Staf masuk · nama" ditampilkan di sini.
  useEffect(() => {
    try {
      const notice = sessionStorage.getItem("mjs-notice");
      if (notice) {
        sessionStorage.removeItem("mjs-notice");
        toast.success(notice);
      }
    } catch {
      /* abaikan */
    }
  }, []);
  useEffect(() => {
    const saved = sessionStorage.getItem("mjs-find");
    if (!saved) return;
    sessionStorage.removeItem("mjs-find");
    setQ(saved);
  }, []);
  // Isi label barcode diatur di Pengaturan (berlaku untuk semua akun). Dimuat dulu supaya tombol Barcode langsung membuka cetakan.
  const [labelOpt, setLabelOpt] = useState<LabelOptions>(LABEL_DEFAULTS);
  useEffect(() => {
    const muat = () => void getLabelBarcode().then((res) => setLabelOpt(cleanLabelOptions(res))).catch(() => undefined);
    muat();
    window.addEventListener("focus", muat);
    return () => window.removeEventListener("focus", muat);
  }, []);
  const [dupOnly, setDupOnly] = usePersistedState("barang:dupOnly", false);
  const [kategori, setKategori] = usePersistedState<string[]>("barang:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("barang:merek", []);
  const [harga, setHarga] = usePersistedState("barang:harga", "");
  const [kategoriQ, setKategoriQ] = useState("");
  const [sorts, setSorts] = usePersistedState<string[]>("barang:sorts", DEFAULT_SORTS);
  const [page, setPage, pageReady] = usePersistedPage("barang:page", [q, dupOnly, sorts, kategori, merek, harga]);
  const [data, setData] = useState<{ total: number; items: Product[]; perPage: number; categories: string[]; mereks?: string[]; adaTanpaMerek?: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");
  // Form Tambah/Ubah ikut diingat selama tab terbuka, supaya isian tidak hilang kalau pindah menu.
  const [form, setForm] = usePersistedState<typeof empty & { stokGudang?: number | null; stokAsal?: number }>("barang:form:data", empty);
  const [useDus, setUseDus] = usePersistedState("barang:form:useDus", false);
  const [open, setOpen] = usePersistedState("barang:form:open", false);
  // Isi form saat dibuka (pembanding). Draf baru dianggap ada kalau isi form BERBEDA dari ini.
  const [baseJson, setBaseJson] = usePersistedState("barang:form:base", JSON.stringify(empty));
  // Varian harga (Pengaturan > Varian Harga). Kolom harga varian di form muncul kalau kategori barang dicentang di sana.
  const [varianMaster, setVarianMaster] = useState<VarianMasterRow[]>([]);
  useEffect(() => {
    if (!canEdit) return;
    void listVarianMaster().then((res) => setVarianMaster(res.items)).catch(() => undefined);
  }, [canEdit, open]);
  const varianForm = varianMaster.filter((m) => m.kategori.includes((form.kategori || "").trim().toLowerCase()));
  const [replaceStock, setReplaceStock] = useState(true);
  const [importing, setImporting] = useState(false);
  const [history, setHistory] = useState<{ item: Product; rows: PriceRow[] | null } | null>(null);
  const [origin, setOrigin] = useState<{ item: Product; data: OriginData | null } | null>(null);
  const importingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const [sheetChanges, setSheetChanges] = useState<SheetChanges | null>(null);
  useClampPage(page, setPage, data?.total, data?.perPage);
  const comments = useComments("barang", (data?.items ?? []).map((i) => i.id));
  // Dari tag komentar: barang yang tidak tampil di halaman awal dicari lewat namanya, filter dikosongkan.
  useCommentFinder("barang", (t) => { setKategori([]); setDupOnly(false); setPage(1); setQ(t.label); });

  // Isian form yang belum disimpan (draf) bertahan walau form ditutup; tidak dibuang saat tombol Tambah/Ubah diklik.
  const changes = draftChanges(form, useDus, baseJson);
  const hasDraft = changes.length > 0;
  async function openForm(next: typeof form, dus: boolean) {
    if (hasDraft) {
      if (form.id && form.id === next.id) { setOpen(true); toast.info("Melanjutkan draf yang belum disimpan"); return; }
      if (!next.id && !form.id) { setOpen(true); toast.info("Melanjutkan draf yang belum disimpan"); return; }
      if (!(await confirmDialog("Ada draf barang yang belum disimpan. Lanjutkan akan menimpa draf tersebut.", { title: "Timpa draf?", confirmText: "Ya, timpa draf", danger: true }))) return;
    }
    setBaseJson(JSON.stringify(next)); setForm(next); setUseDus(dus); setOpen(true);
  }
  // Batal/tutup: kalau tidak ada yang diubah, form dikosongkan lagi (bukan draf). Kalau ada perubahan, isian disimpan sebagai draf.
  function closeForm() {
    setOpen(false);
    if (!hasDraft) { setForm(empty); setBaseJson(JSON.stringify(empty)); setUseDus(false); }
  }

  function discardDraft() {
    setOpen(false); setForm(empty); setBaseJson(JSON.stringify(empty)); setUseDus(false);
    toast.success("Draf dibuang");
  }

  function openHistory(item: Product) {
    setHistory({ item, rows: null });
    void listPriceHistory({ data: { productId: item.id } })
      .then((rows) => setHistory((cur) => cur && cur.item.id === item.id ? { item, rows: rows as PriceRow[] } : cur))
      .catch((e: Error) => { toast.error(e.message); setHistory(null); });
  }

  function openOrigin(item: Product) {
    setOrigin({ item, data: null });
    void listProductSuppliers({ data: { productId: item.id } })
      .then((data) => setOrigin((cur) => cur && cur.item.id === item.id ? { item, data: data as OriginData } : cur))
      .catch((e: Error) => { toast.error(e.message); setOrigin(null); });
  }

  // Nilai cari/filter dipulihkan dari sessionStorage setelah render pertama, jadi ada dua permintaan beruntun
  // (pertama dengan filter kosong, kedua dengan filter pulihan). Hanya jawaban permintaan TERBARU yang dipakai,
  // supaya jawaban lambat yang tanpa filter tidak menimpa hasil yang sudah tersaring.
  const loadSeq = useRef(0);
  function load(next = page) {
    const seq = ++loadSeq.current;
    void listProducts({ data: { q, dupOnly, page: next, sorts, kategori, merek, harga } })
      .then((res) => { if (seq !== loadSeq.current) return; setLoadError(""); setData(res); })
      .catch((error: Error) => { if (seq !== loadSeq.current) return; setLoadError(error.message || "Gagal memuat daftar barang."); });
  }
  useEffect(() => {
    if (!pageReady) return;
    load(page);
    // Segarkan otomatis tiap 20 detik, hanya saat tab terlihat. Saat tab kembali dibuka, langsung disegarkan (onFocus).
    const timer = setInterval(() => { if (!importingRef.current && !document.hidden) load(page); }, 20000);
    const onFocus = () => { if (!importingRef.current) load(page); };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [pageReady, q, dupOnly, page, sorts, kategori, merek, harga]);
  // Kategori berganti -> buang merek terpilih yang tidak ada di kategori itu.
  useEffect(() => {
    if (!data?.mereks) return;
    const ada = new Set(data.mereks.map((m) => m.toLowerCase()));
    if (data.adaTanpaMerek) ada.add("tanpa merek");
    setMerek((prev) => { const next = prev.filter((m) => ada.has(m.toLowerCase())); return next.length === prev.length ? prev : next; });
  }, [data?.mereks, data?.adaTanpaMerek]);

  const goPage = (next: number) => {
    setPage(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-4">
      {canEdit && hasDraft && !open ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-bold">Draf belum disimpan: {form.id ? "Ubah" : "Tambah"} barang {form.nama ? `"${form.nama}"` : "(tanpa nama)"}</p>
          <ul className="mt-1.5 grid gap-0.5 text-xs">
            {changes.map((c) => (<li key={c.label}><b>{c.label}:</b> {c.from} → <b>{c.to}</b></li>))}
          </ul>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-lg bg-amber-500 px-3 text-xs font-bold text-amber-950 hover:bg-amber-400">Lanjutkan</button>
            <button type="button" onClick={async () => { if (await confirmDialog("Perubahan yang belum disimpan akan dibuang.", { title: "Buang draf?", confirmText: "Ya, buang", danger: true })) discardDraft(); }} className="h-8 rounded-lg border border-amber-400 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100">Buang draf</button>
          </div>
        </div>
      ) : null}
      <Panel>
        <div className="flex flex-col gap-3">
          <ExpandGroup align="start" className="self-start">
            {canEdit ? <ExpandButton size="md" variant="primary" label="Tambah Barang" icon={<Plus />} onClick={() => void openForm(empty, false)} /> : null}
            {canEdit && hasDraft && !open ? <ExpandButton size="md" label="Lanjutkan Draf" icon={<Pencil />} onClick={() => setOpen(true)} /> : null}
            {canEdit ? (
              <>
                <ExpandButton size="md" label="Import CSV" icon={<Upload />} disabled={importing} onClick={() => fileInputRef.current?.click()} />
                <input
                  ref={fileInputRef}
                  className="hidden"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void file.text().then(async (text) => {
                      const rows = parseCsv(text);
                      if (!rows.length) throw new Error("CSV tidak dikenali. Pastikan ada kolom KODE SPAREPART dan NAMA SPAREPART.");
                      if (importingRef.current) throw new Error("Impor sedang berjalan, mohon tunggu.");
                      importingRef.current = true;
                      setImporting(true);
                      let created = 0;
                      let updated = 0;
                      const size = 40;
                      const id = toast.loading(`Mengimpor 0 / ${rows.length} baris...`);
                      try {
                        for (let i = 0; i < rows.length; i += size) {
                          const result = await importProducts({ data: { rows: rows.slice(i, i + size), replaceStock } });
                          created += result.created;
                          updated += result.updated;
                          toast.loading(`Mengimpor ${Math.min(i + size, rows.length)} / ${rows.length} baris...`, { id });
                        }
                        toast.success("Impor barang selesai", { id, description: `${created} barang baru ditambahkan, ${updated} barang diperbarui.` });
                      } catch (error) {
                        toast.error(`${(error as Error).message} (sudah masuk: ${created} baru, ${updated} diperbarui — impor ulang aman)`, { id });
                      } finally {
                        importingRef.current = false;
                        setImporting(false);
                      }
                      load(1);
                    }).catch((error: Error) => toast.error(error.message));
                  }}
                />
              </>
            ) : null}
            {!isStaf ? <ExpandButton
              size="md"
              label="Export CSV"
              icon={<Download />}
              onClick={() => {
                void exportProducts().then((csv) => {
                  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${shopBrand().nama.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-stok.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }).catch((error: Error) => toast.error(error.message));
              }}
            /> : null}
            {!isStaf ? (
              <>
                <ExpandButton size="md" label="Cocokkan dengan Sheet" icon={<RefreshCw />} onClick={() => sheetInputRef.current?.click()} />
                <input
                  ref={sheetInputRef}
                  className="hidden"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const id = toast.loading("Membandingkan dengan CSV sheet...");
                    void Promise.all([file.text(), exportProducts()]).then(([sheetCsv, appCsv]) => {
                      setSheetChanges(buildSheetChanges(appCsv, sheetCsv));
                      toast.dismiss(id);
                    }).catch((error: Error) => toast.error(error.message, { id }));
                  }}
                />
              </>
            ) : null}
          </ExpandGroup>
          {sheetChanges ? <SheetSyncDialog data={sheetChanges} onClose={() => setSheetChanges(null)} /> : null}
          <SearchField placeholder="Cari nama barang, part number, atau kategori..." value={q} onChange={(v) => { setPage(1); setQ(v); }} />
          <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
            <label className="pill-ctl cursor-pointer" title="Tampilkan hanya barang dengan part number dan merek yang sama"><input type="checkbox" checked={dupOnly} onChange={(e) => { setPage(1); setDupOnly(e.target.checked); }} />Hanya yang kembar</label>
            <div className="relative">
              <input className={`${inputClass} w-full !h-11 !rounded-[0.875rem] pr-8 md:w-52`} inputMode="numeric" placeholder="Harga (45 / 45.000)" title="Ketik 45 atau 45.000 untuk menampilkan barang berharga Rp 45.000. Rentang: 45-60" value={harga} onChange={(e) => { setPage(1); setHarga(e.target.value); }} />
              {harga ? <button type="button" aria-label="Hapus filter harga" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800" onClick={() => { setPage(1); setHarga(""); }}><X size={16} /></button> : null}
            </div>
            <details className="relative min-w-[240px]" id="kategori-barang-dropdown">
              <summary className="pill-ctl w-full cursor-pointer list-none justify-between">
                <span className="truncate">
                  {kategori.length === 0
                    ? "Semua Kategori"
                    : kategori.length <= 2
                      ? kategori.join(", ")
                      : `${kategori.length} kategori dipilih`}
                </span>
                <span className="shrink-0 text-slate-500">▾</span>
              </summary>
              <div className="absolute left-0 top-12 z-20 w-full min-w-[300px] overflow-hidden rounded-xl border border-line bg-white shadow-xl">
                <div className="space-y-2 border-b border-line bg-white p-3">
                  <input
                    className="h-10 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-blue-500"
                    placeholder="Cari nama kategori..."
                    value={kategoriQ}
                    onChange={(e) => setKategoriQ(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="flex-1 rounded-lg border border-line px-3 py-2 text-left text-sm font-bold hover:bg-slate-50"
                      onClick={() => { setPage(1); setKategori([]); setKategoriQ(""); }}
                    >
                      ☑ Semua Kategori
                    </button>
                    {kategori.length > 0 && (
                      <button
                        type="button"
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-danger hover:bg-red-100"
                        onClick={() => { setPage(1); setKategori([]); }}
                      >
                        Hapus semua
                      </button>
                    )}
                  </div>
                </div>

                {kategori.length > 0 && (
                  <div className="border-b border-line bg-blue-50/60 px-3 py-2">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-blue-700">Dipilih ({kategori.length})</p>
                    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                      {kategori.map((item) => (
                        <button
                          key={`sel-${item}`}
                          type="button"
                          className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                          onClick={() => { setPage(1); setKategori((prev) => prev.filter((v) => v.toLowerCase() !== item.toLowerCase())); }}
                          title="Klik untuk batal pilih"
                        >
                          {item} <span className="opacity-80">×</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="max-h-52 space-y-0.5 overflow-y-auto p-2">
                  {(() => {
                    const all = data?.categories ?? [];
                    const qq = kategoriQ.trim().toLowerCase();
                    const filtered = qq ? all.filter((item) => item.toLowerCase().includes(qq)) : all;
                    const selectedSet = new Set(kategori.map((v) => v.toLowerCase()));
                    const ordered = [
                      ...filtered.filter((item) => selectedSet.has(item.toLowerCase())),
                      ...filtered.filter((item) => !selectedSet.has(item.toLowerCase())),
                    ];
                    if (ordered.length === 0) {
                      return <p className="px-2 py-4 text-center text-xs text-slate-600">Tidak ada kategori cocok</p>;
                    }
                    return ordered.map((item) => {
                      const checked = selectedSet.has(item.toLowerCase());
                      return (
                        <label
                          key={item}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 ${checked ? "bg-blue-50 font-semibold text-blue-800" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setPage(1);
                              setKategori((prev) =>
                                e.target.checked
                                  ? [...prev, item]
                                  : prev.filter((value) => value.toLowerCase() !== item.toLowerCase())
                              );
                            }}
                          />
                          <span>{item}</span>
                        </label>
                      );
                    });
                  })()}
                </div>

                <div className="border-t border-line bg-slate-50 p-3">
                  <button
                    type="button"
                    className="h-10 w-full rounded-lg bg-slate-800 text-sm font-bold text-white hover:bg-slate-900"
                    onClick={() => {
                      const el = document.getElementById("kategori-barang-dropdown") as HTMLDetailsElement | null;
                      if (el) el.open = false;
                      setKategoriQ("");
                    }}
                  >
                    OK — Terapkan ({kategori.length || "Semua"})
                  </button>
                </div>
              </div>
            </details>
        <MultiFilter allLabel="Semua Merek" noun="merek" options={data?.mereks ?? []} extraOption={data?.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={(next) => { setPage(1); setMerek(next); }} />
        <SortPicker value={sorts} onChange={(next) => { setPage(1); setSorts(next); }} />
            <ExpandGroup className="self-start"><ExpandButton size="md" label="Reset" icon={<RotateCcw />} onClick={() => { setQ(""); setHarga(""); setDupOnly(false); setKategori([]); setMerek([]); setKategoriQ(""); setSorts(DEFAULT_SORTS); setPage(1); }} /></ExpandGroup>
          </div>
        </div>
        {canEdit ? (
          <div className="mt-3">
            <InfoBanner>
              <label className="flex cursor-pointer items-center gap-2 font-medium">
                <input type="checkbox" checked={replaceStock} onChange={(e) => setReplaceStock(e.target.checked)} />
                Saat impor, pastikan stok dengan angka STOK di file (timpa stok toko)
              </label>
              <details className="mt-1 text-xs text-blue-900/80">
                <summary className="cursor-pointer font-semibold">Format file Google Sheet</summary>
                <p className="mt-1">
                  Kolom: KODE SPAREPART, NAMA SPAREPART, JENIS BARANG, STOK, HARGA. Contoh nama `101486 / ACTUATOR IDLE SPEED AVANZA, XENIA - DAIHATSU (G)` dibaca sebagai kode pajak 101486, nama barang, merek DAIHATSU (G). Part number tetap 89690-BZ010-001. Kode SP- untuk barcode dibuat otomatis.
                </p>
              </details>
            </InfoBanner>
          </div>
        ) : null}
      </Panel>
      <Panel className="overflow-x-auto">
        <div className="mb-3"><NumberPager page={page} total={data?.total ?? 0} perPage={data?.perPage ?? 15} unit="Data" onPage={goPage} /></div>
        {loadError ? <p className="mb-3 text-sm text-danger">{loadError}</p> : null}
        <StockTable
          variant="barang"
          onAmbil={me.canGudang ? setAmbil : undefined}
          rowProps={(item) => comments.row(item.id, item.nama)}
          items={data?.items ?? []}
          q={q}
          groupByPart={hideCategoryHeaders(sorts, dupOnly)}
          groupByMerek={groupsByMerek(sorts, dupOnly)}
          onOpen={canEdit ? undefined : (item) => setDetail(item)}
          actions={(item) => isStaf ? (
            <ExpandGroup>
              <ExpandButton label="Detail" icon={<Eye />} onClick={() => setDetail(item)} />
              <ExpandButton label="Riwayat harga" icon={<History />} onClick={() => openHistory(item)} />
            </ExpandGroup>
          ) : (
            <ExpandGroup>
              <CommentButton kind="barang" refId={item.id} label={item.nama} mark={comments.marks[String(item.id)]} />
              {!canEdit ? <ExpandButton label="Detail" icon={<Eye />} onClick={() => setDetail(item)} /> : null}
              <ExpandButton label="Riwayat harga" icon={<History />} onClick={() => openHistory(item)} />
              {me.role !== "Kasir" ? <ExpandButton label="Pemasok" icon={<Truck />} onClick={() => openOrigin(item)} /> : null}
              <ExpandButton label="Barcode" icon={<Barcode />} onClick={() => void printBarcode(item, labelOpt)} />
              {canEdit ? (
                <>
                  <ExpandButton label="Ubah" icon={<Pencil />} onClick={() => void openForm({ ...item, id: item.id, stokAsal: item.stok, varianHarga: varianHargaOf(item) }, Boolean(item.satuanAlt && item.isiSatuanAlt > 0))} />
                  <ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={async () => { if (await confirmDialog(`Barang "${item.nama}" akan dihapus dari daftar.`, { title: "Hapus barang?", danger: true })) void deleteProduct({ data: { id: item.id } }).then(() => { toast.success("Barang berhasil dihapus", { description: item.nama }); load(); }).catch((e: Error) => toast.error(e.message)); }} />
                </>
              ) : null}
            </ExpandGroup>
          )}
        />
        <div className="mt-3"><NumberPager page={page} total={data?.total ?? 0} perPage={data?.perPage ?? 15} unit="Data" onPage={goPage} /></div>
      </Panel>
      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-end bg-ink/40 p-0 sm:place-items-center sm:p-4">
          <form
            className="max-h-[92dvh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-2xl bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-3xl sm:rounded-2xl sm:p-8"
            onSubmit={(event) => {
              event.preventDefault();
              if (useDus && form.isiSatuanAlt <= 0) {
                toast.error(`Isi nama satuan kedua dan jumlah ${form.satuan || "Pcs"} di dalam 1 ${form.satuanAlt.trim() || "satuan kedua"}.`);
                return;
              }
              const varianHarga = Object.fromEntries(varianForm.map((m) => [String(m.id), form.varianHarga?.[String(m.id)] ?? ""]));
              const base = useDus ? { ...form, satuanAlt: form.satuanAlt.trim() || "Dus" } : { ...form, satuanAlt: "", isiSatuanAlt: 0, hargaJualAlt: 0 };
              const payload = { ...base, varianHarga };
              void saveProduct({ data: payload })
                .then(() => { setOpen(false); setForm(empty); setBaseJson(JSON.stringify(empty)); setUseDus(false); toast.success(form.id ? "Barang berhasil diubah" : "Barang berhasil ditambahkan", { description: `${form.nama}${form.partNumber ? ` · ${form.partNumber}` : ""}` }); load(); })
                .catch((error: Error) => toast.error(error.message));
            }}
          >
            <h2 className="text-xl font-bold sm:text-2xl">{form.id ? "Ubah barang" : "Barang baru"}</h2>
            {hasDraft ? (
              <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-bold">Belum disimpan ({changes.length} perubahan)</p>
                <ul className="mt-1 grid gap-0.5">{changes.map((c) => (<li key={c.label}><b>{c.label}:</b> {c.from} → <b>{c.to}</b></li>))}</ul>
                <button type="button" onClick={discardDraft} className="mt-1.5 font-bold underline">Buang draf</button>
              </div>
            ) : null}
            <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-5">
              <Field label="Nama"><input className={inputClass} value={form.nama} onChange={(e) => {
                const nama = e.target.value;
                const pack = packFromName(nama);
                if (pack && form.isiSatuanAlt <= 0) {
                  setUseDus(true);
                  setForm({ ...form, nama, satuanAlt: form.satuanAlt || "Dus", isiSatuanAlt: pack.pcs });
                  return;
                }
                setForm({ ...form, nama });
              }} /></Field>
              <Field label="Part number"><input className={inputClass} value={form.partNumber} onChange={(e) => setForm({ ...form, partNumber: e.target.value })} /></Field>
              <Field label="Part number lain"><input className={inputClass} value={form.partNumbersAlt} onChange={(e) => setForm({ ...form, partNumbersAlt: e.target.value })} /></Field>
              <Field label="Kategori"><input className={inputClass} value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })} /></Field>
              <Field label="Merek"><input className={inputClass} value={form.merek} onChange={(e) => setForm({ ...form, merek: e.target.value })} /></Field>
              <Field label="Satuan"><input className={inputClass} value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} /></Field>
              {form.id ? (
                <>
                  <Field label="Stok gudang (baca saja)">
                    <div className={`${inputClass} num flex items-center bg-amber-50 font-bold text-amber-900`} title="Stok gudang diubah lewat menu Stok Gudang atau Stok Opname">
                      {form.stokGudang != null ? `${form.stokGudang.toLocaleString("id-ID")} ${form.satuan || "Pcs"}` : "–"}
                    </div>
                  </Field>
                  <Field label={`Stok toko (${form.satuan || "Pcs"})`}><input className={`${inputClass} num`} value={form.stok} onChange={(e) => setForm({ ...form, stok: Number(e.target.value) || 0 })} /></Field>
                  {form.stokAsal != null && form.stok !== form.stokAsal ? (
                    <p className="sm:col-span-2 -mt-1 text-xs font-medium text-amber-700">Stok toko diubah dari {form.stokAsal.toLocaleString("id-ID")} menjadi {form.stok.toLocaleString("id-ID")} dan akan tercatat di riwayat aktivitas. Stok gudang tidak ikut berubah.</p>
                  ) : null}
                </>
              ) : (
                <Field label={`Stok awal toko (${form.satuan || "Pcs"})`}><input className={`${inputClass} num`} value={form.stok} onChange={(e) => setForm({ ...form, stok: Number(e.target.value) || 0 })} /></Field>
              )}
              <Field label={`Stok minimum (${form.satuan || "Pcs"})`}><input className={`${inputClass} num`} value={form.stokMin} onChange={(e) => setForm({ ...form, stokMin: Number(e.target.value) || 0 })} /></Field>
              <Field label="Harga beli"><input className={`${inputClass} num`} value={grouped(form.hargaBeli)} onChange={(e) => setForm({ ...form, hargaBeli: digits(e.target.value) })} /></Field>
              <Field label={`Harga jual per ${form.satuan || "Pcs"}`}><input className={`${inputClass} num`} value={grouped(form.hargaJual)} onChange={(e) => setForm({ ...form, hargaJual: digits(e.target.value) })} /></Field>
            </div>
            {varianForm.length ? (
              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 sm:p-4">
                <p className="text-base font-bold">Harga varian</p>
                <p className="mt-0.5 text-xs text-slate-600">Kategori {form.kategori.trim()} memakai varian ini (diatur di Pengaturan). Stok tetap satu. Boleh dikosongkan dulu: Kasir memakai harga jual biasa dan harganya bisa diubah saat transaksi.</p>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  {varianForm.map((m) => {
                    const v = form.varianHarga?.[String(m.id)] ?? "";
                    return (
                      <Field key={m.id} label={`Harga ${m.nama} per ${form.satuan || "Pcs"}`}>
                        <input className={`${inputClass} num`} placeholder="Belum diisi" value={v === "" ? "" : grouped(Number(v))}
                          onChange={(e) => { const raw = e.target.value.replace(/\D/g, ""); setForm({ ...form, varianHarga: { ...(form.varianHarga ?? {}), [String(m.id)]: raw === "" ? "" : String(Number(raw)) } }); }} />
                      </Field>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div className="mt-5 rounded-xl border border-line p-3 sm:p-4">
              <p className="text-base font-bold">Satuan jual</p>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 [&>button]:min-h-12 [&>button]:text-base">
                <button type="button" className={`${!useDus ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-300" : "bg-transparent text-slate-500"}`} onClick={() => setUseDus(false)}>Satu satuan</button>
                <button type="button" className={`${useDus ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-300" : "bg-transparent text-slate-500"}`} onClick={() => setUseDus(true)}>Dua satuan</button>
              </div>
              {!useDus ? <p className="mt-2 text-sm text-slate-600">Barang ini hanya dijual per {form.satuan || "Pcs"}. Stok yang diisi adalah jumlah {form.satuan || "Pcs"}.</p> : (
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <Field label="Nama satuan"><input className={inputClass} value={form.satuanAlt} onChange={(e) => setForm({ ...form, satuanAlt: e.target.value })} placeholder="Dus" /></Field>
                  <Field label={`Isi 1 ${form.satuanAlt || "dus"} (berapa ${form.satuan || "pcs"})`}><input className={`${inputClass} num`} value={form.isiSatuanAlt || ""} onChange={(e) => setForm({ ...form, isiSatuanAlt: Number(e.target.value) || 0 })} placeholder="12" /></Field>
                  <Field label={`Harga jual 1 ${form.satuanAlt || "dus"}`}><input className={`${inputClass} num`} value={grouped(form.hargaJualAlt)} onChange={(e) => setForm({ ...form, hargaJualAlt: digits(e.target.value) })} /></Field>
                  <p className="self-end text-xs text-blue-800">
                    {form.isiSatuanAlt > 0
                      ? `1 ${form.satuanAlt || "Dus"} = ${form.isiSatuanAlt} ${form.satuan || "Pcs"}${packFromName(form.nama) ? ` @ ${packFromName(form.nama)?.ukuran}` : ""}. Stok ${form.stok} ${form.satuan || "Pcs"} = ${Math.floor(form.stok / form.isiSatuanAlt)} ${form.satuanAlt || "Dus"}${form.stok % form.isiSatuanAlt ? ` + ${form.stok % form.isiSatuanAlt} ${form.satuan || "Pcs"}` : ""}.`
                      : `Isi berapa ${form.satuan || "Pcs"} di dalam 1 ${form.satuanAlt || "satuan kedua"}. Penjualan ${form.satuanAlt || "satuan kedua"} akan mengurangi stok ${form.satuan || "Pcs"} sebanyak angka itu.`}
                  </p>
                </div>
              )}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-x-5">
              <Field label="Status pajak">
                <select className={inputClass} value={form.pajakStatus} onChange={(e) => setForm({ ...form, pajakStatus: e.target.value })}>
                  <option>Non Pajak</option>
                  <option>Pajak</option>
                </select>
              </Field>
              <Field label="Kode pajak"><input className={inputClass} disabled={form.pajakStatus !== "Pajak"} value={form.kodePajak} onChange={(e) => setForm({ ...form, kodePajak: e.target.value })} /></Field>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="h-12 rounded-xl px-5 text-base font-semibold" onClick={closeForm}>Batal</button>
              <PrimaryButton type="submit">Simpan</PrimaryButton>
            </div>
          </form>
        </div>
      ) : null}
      {detail ? <ProductDetailModal item={detail} onClose={() => setDetail(null)} onAmbil={me.canGudang ? (item) => { setDetail(null); setAmbil(item); } : undefined} /> : null}
      {ambil ? <AmbilProdukDialog product={ambil} onClose={() => setAmbil(null)} onDone={() => { setAmbil(null); load(); }} /> : null}
      {origin ? <OriginModal item={origin.item} data={origin.data} onClose={() => setOrigin(null)} onGoInvoice={(inv) => { setOrigin(null); void navigate({ to: "/pemasok", search: { inv } }); }} /> : null}
      {history ? <PriceHistoryModal item={history.item} rows={history.rows} showBeli={me.role !== "Kasir" && !isStaf} showSumber={me.role !== "Kasir"} onGoInvoice={me.role === "Admin" ? (inv) => { setHistory(null); void navigate({ to: "/pemasok", search: { inv } }); } : undefined} onClose={() => setHistory(null)} /> : null}
    </div>
  );
}

type PriceRow = { tanggal: string; hargaBeli: number; hargaJual: number; hargaJualAlt: number; hargaVarian?: Record<string, number>; awal: boolean; sumber?: { tipe: "pemasok" | "manual" | "opname"; oleh?: string; invoiceNo: string; supplierName: string; supplierId: number | null; diubah: boolean; tersedia: boolean } | null };

function dateOnly(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

/** Riwayat harga satu barang: tanggal dan harga setelah perubahan, terbaru di atas. */
const PRICE_HISTORY_PAGE_SIZE = 10;

/** Penomoran halaman untuk popup: sama dengan halaman lain (« ‹ 1 2 3 › »), tanpa menggulir halaman di belakang popup. */
function MiniPager({ page, pages, total, noun, onPage }: { page: number; pages: number; from?: number; to?: number; total: number; noun: string; onPage: (page: number) => void }) {
  return (
    <div className="mt-3">
      <NumberPager page={page} total={total} perPage={Math.max(1, Math.ceil(total / Math.max(1, pages)))} unit={noun.charAt(0).toUpperCase() + noun.slice(1)} onPage={onPage} scroll={false} />
    </div>
  );
}

function PriceHistoryModal({ item, rows, showBeli, showSumber, onGoInvoice, onClose }: { item: Product; rows: PriceRow[] | null; showBeli: boolean; showSumber: boolean; onGoInvoice?: (invoiceNo: string) => void; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil((rows?.length ?? 0) / PRICE_HISTORY_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PRICE_HISTORY_PAGE_SIZE;
  const hasDus = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
  type Key = "hargaJual" | "hargaJualAlt" | "hargaBeli";
  const cols: Array<{ key: Key; label: string }> = [
    { key: "hargaJual", label: `Harga Jual / ${item.satuan}` },
    ...(hasDus ? [{ key: "hargaJualAlt" as Key, label: `Harga Jual / ${item.satuanAlt}` }] : []),
    ...(showBeli ? [{ key: "hargaBeli" as Key, label: "Harga Beli" }] : []),
  ];
  // Kolom harga varian: nama varian yang pernah punya harga di riwayat, ditambah varian yang berlaku sekarang.
  const varianCols = [...new Set([...(item.varian ?? []).map((v) => v.nama), ...(rows ?? []).flatMap((r) => Object.keys(r.hargaVarian ?? {}))])];
  function varianCell(row: PriceRow, older: PriceRow | undefined, nama: string) {
    const value = row.hargaVarian?.[nama];
    const prev = older?.hargaVarian?.[nama];
    const diff = older && value != null && prev != null ? value - prev : 0;
    const baru = older && value != null && prev == null;
    return (
      <td key={`v-${nama}`} className="num px-3 py-2 text-right">
        {value == null ? <span className="text-muted">-</span> : <span className={diff || baru ? "font-bold" : ""}>{rupiah(value)}</span>}
        {diff ? <span className={`ml-1 block text-[11px] font-semibold ${diff > 0 ? "text-emerald-700" : "text-danger"}`}>{diff > 0 ? "▲ naik " : "▼ turun "}{grouped(Math.abs(diff))}</span> : null}
        {baru ? <span className="ml-1 block text-[11px] font-semibold text-emerald-700">baru diisi</span> : null}
      </td>
    );
  }
  function cell(row: PriceRow, older: PriceRow | undefined, key: Key) {
    const value = row[key];
    const diff = older ? value - older[key] : 0;
    return (
      <td key={key} className="num px-3 py-2 text-right">
        <span className={diff ? "font-bold" : ""}>{rupiah(value)}</span>
        {diff ? <span className={`ml-1 block text-[11px] font-semibold ${diff > 0 ? "text-emerald-700" : "text-danger"}`}>{diff > 0 ? "▲ naik " : "▼ turun "}{grouped(Math.abs(diff))}</span> : null}
      </td>
    );
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-3" onClick={onClose}>
      <div className={`flex max-h-[90vh] w-full ${varianCols.length ? "max-w-5xl" : "max-w-3xl"} flex-col rounded-2xl bg-panel shadow-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="text-lg font-extrabold">Riwayat Harga</h3>
            <p className="text-sm text-muted">{item.nama}{item.partNumber ? ` · ${item.partNumber}` : ""}</p>
          </div>
          <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={onClose}>Tutup</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          {rows === null ? <p className="py-8 text-center text-sm text-muted">Memuat riwayat harga...</p> : null}
          {rows && rows.length === 0 ? <p className="py-8 text-center text-sm text-muted">Belum ada riwayat harga untuk barang ini.</p> : null}
          {rows && rows.length ? (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-muted">
                <tr><th className="px-3 py-2 text-left">Tanggal</th>{cols.map((col) => <th key={col.key} className="px-3 py-2 text-right">{col.label}</th>)}{varianCols.map((nama) => <th key={`v-${nama}`} className="px-3 py-2 text-right">Harga {nama}</th>)}{showSumber ? <th className="px-3 py-2 text-left">Sumber</th> : null}</tr>
              </thead>
              <tbody>
                {rows.slice(pageStart, pageStart + PRICE_HISTORY_PAGE_SIZE).map((row, i) => { const index = pageStart + i; return (
                  <tr key={`${row.tanggal}-${index}`} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{dateOnly(row.tanggal)}{row.awal ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">Harga awal</span> : null}</td>
                    {cols.map((col) => cell(row, rows[index + 1], col.key))}
                    {varianCols.map((nama) => varianCell(row, rows[index + 1], nama))}
                    {showSumber ? (
                      <td className="px-3 py-2 text-xs">
                        {row.sumber?.tipe === "pemasok" ? (
                          <>
                            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-muted">{row.sumber.diubah ? "Ubah barang masuk" : "Barang masuk"}</span>
                            <span className="block">
                              <span className="font-semibold">{row.sumber.supplierName}</span>
                              <span className="text-muted"> - </span>
                              {onGoInvoice && row.sumber.tersedia ? (
                                <span role="link" tabIndex={0} className="cursor-pointer font-mono font-bold text-accent underline" title="Buka data penerimaan pemasok ini" onClick={() => onGoInvoice(row.sumber!.invoiceNo)} onKeyDown={(e) => { if (e.key === "Enter") onGoInvoice(row.sumber!.invoiceNo); }}>{row.sumber.invoiceNo}</span>
                              ) : <span className="font-mono font-bold">{row.sumber.invoiceNo}</span>}
                            </span>
                            {!row.sumber.tersedia ? <span className="block text-xs font-semibold text-slate-600">(penerimaan sudah dihapus)</span> : null}
                          </>
                        ) : row.sumber?.tipe === "opname" ? (
                          <>
                            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-muted">Stok Opname</span>
                            <span className="block font-semibold">Diubah saat cek stok{row.sumber.oleh ? ` oleh ${row.sumber.oleh}` : ""}</span>
                          </>
                        ) : row.sumber?.tipe === "manual" ? <span className="text-muted">Perubahan manual</span> : <span className="text-muted">-</span>}
                      </td>
                    ) : null}
                  </tr>
                ); })}
              </tbody>
            </table>
          ) : null}
          {rows && rows.length > 0 ? (
            <div className="mt-3">
              <NumberPager page={currentPage} total={rows.length} perPage={PRICE_HISTORY_PAGE_SIZE} unit="Perubahan" onPage={setPage} scroll={false} />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted">Riwayat tercatat otomatis sejak fitur ini dipasang. Angka tebal berarti harga itu berubah dibanding sebelumnya.</p>
        </div>
      </div>
    </div>
  );
}

function parseCsv(text: string) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  const headerIndex = lines.findIndex((line) => {
    const cells = splitCsv(line).map((cell) => cell.trim().toUpperCase());
    return cells.some((cell) => cell === "KODE SPAREPART" || cell === "NAMA SPAREPART" || cell === "PART NUMBER");
  });
  if (headerIndex < 0 || headerIndex === lines.length - 1) return [];
  const headers = splitCsv(lines[headerIndex]);
  return lines.slice(headerIndex + 1).map((line) => {
    let cells = splitCsv(line);
    if (cells.length > headers.length) {
      const nameIndex = headers.findIndex((header) => {
        const name = header.trim().toUpperCase();
        return name === "NAMA SPAREPART" || name === "NAMA";
      });
      if (nameIndex >= 0) {
        const extra = cells.length - headers.length;
        const nama = cells.slice(nameIndex, nameIndex + 1 + extra).join(", ");
        cells = [...cells.slice(0, nameIndex), nama, ...cells.slice(nameIndex + 1 + extra)];
      }
    }
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    return row;
  }).filter((row) => Object.values(row).some((value) => value.trim()));
}

function splitCsv(line: string) {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else quoted = !quoted;
    } else if ((ch === "," || ch === ";") && !quoted) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

async function printBarcode(item: Product, opt: LabelOptions) {
  // Label Pcs dan label Dus diatur sendiri di Pengaturan > Label Barcode. Label Dus hanya untuk barang yang punya satuan besar.
  const plan: Array<{ f: LabelFields; code: string; harga: number; satuan: string }> = [];
  if (labelAdaIsi(opt.pcs)) plan.push({ f: opt.pcs, code: `${item.kode}-PCS`, harga: item.hargaJual, satuan: item.satuan || "Pcs" });
  if (item.satuanAlt && labelAdaIsi(opt.dus)) plan.push({ f: opt.dus, code: `${item.kode}-DUS`, harga: item.hargaJualAlt, satuan: item.satuanAlt });
  if (!plan.length) {
    toast.error(item.satuanAlt ? "Tidak ada label yang diaktifkan. Atur di Pengaturan > Label Barcode." : "Label Pcs tidak diaktifkan dan barang ini tidak punya Dus. Atur di Pengaturan > Label Barcode.");
    return;
  }
  const g = opt.gaya;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const JsBarcode = plan.some((p) => p.f.barcode) ? (await import("jsbarcode")).default : null;
  /** Barcode dibuat memenuhi lebar label (viewBox) supaya tajam dan rapi di kertas berapa pun. */
  const make = (code: string, tampilKode: boolean) => {
    if (!JsBarcode) return "";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    JsBarcode(svg, code, { format: "CODE128", width: g.barTebal, height: 54, displayValue: tampilKode, fontSize: g.kodeBarcode.ukuran, fontOptions: g.kodeBarcode.tebal >= 600 ? "bold" : "", textMargin: 2, font: "Consolas, 'Courier New', monospace", margin: 6 });
    const w = parseFloat(svg.getAttribute("width") ?? "") || 0;
    const h = parseFloat(svg.getAttribute("height") ?? "") || 0;
    if (w && h) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.setAttribute("style", "display:block;width:100%;height:auto;max-height:20mm");
    return svg.outerHTML;
  };
  const label = ({ f, code, harga, satuan }: (typeof plan)[number]) => {
    const subParts = [f.merek && item.merek, f.partNumber && (item.partNumber ? `PN ${item.partNumber}` : "")].filter(Boolean) as string[];
    const sub = g.subPisah ? subParts.map((t) => `<div class="sub">${esc(t)}</div>`).join("") : subParts.length ? `<div class="sub">${esc(subParts.join("  ·  "))}</div>` : "";
    const pajak = f.kodePajak && item.kodePajak ? `<span class="pajak">${esc(item.kodePajak)}</span>` : "";
    const head = (f.nama ? `<div class="nama">${esc(item.nama)}</div>` : "") + sub + (pajak ? `<div class="meta">${pajak}</div>` : "");
    const price = f.harga ? `<div class="harga"><span class="rp">Rp</span>${esc(rupiah(harga).replace(/^Rp\s*/, ""))}<span class="satuan">/ ${esc(satuan)}</span></div>` : "";
    return `<section class="label">${head ? `<div class="head">${head}</div>` : ""}${f.barcode ? `<div class="bar">${make(code, f.kodeBarcode)}</div>` : ""}${price}</section>`;
  };
  const labels = plan.map(label);
  const u = opt.ukuran;
  const data = JSON.stringify({ labels, ukuran: u, barTinggi: g.barTinggi }).replace(/</g, "\\u003c");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Label ${esc(item.nama)}</title>
  <style id="pg"></style>
  <style>
    * { box-sizing: border-box; }
    :root { --s: 1; --w: 70mm; --bar: 20mm; }
    body { margin: 0; font-family: "Segoe UI", Arial, Helvetica, sans-serif; color: #111; background: #e5e7eb; }
    .bar-top { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 8px 12px; padding: 8px 12px; background: #fff; border-bottom: 1px solid #d1d5db; font-size: 12px; color: #475569; }
    .bar-top .info { flex: 1 1 100%; }
    .ctl { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
    .ctl label { display: grid; gap: 2px; font-size: 11px; font-weight: 600; color: #334155; }
    .ctl input[type=number] { width: 64px; padding: 4px 6px; font: inherit; font-size: 13px; border: 1px solid #cbd5e1; border-radius: 6px; }
    .ctl .chk { display: flex; align-items: center; gap: 4px; padding-bottom: 5px; }
    .bar-top button { font: inherit; font-weight: 700; padding: 6px 14px; border: 0; border-radius: 8px; background: #1d4ed8; color: #fff; cursor: pointer; }
    .sheet { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 14px; }
    .label { width: var(--w); background: #fff; padding: max(.8mm, calc(3.5mm * var(--s))) max(1mm, calc(4mm * var(--s))); text-align: center; border-radius: 2mm; box-shadow: 0 1px 4px rgba(0,0,0,.18); break-inside: avoid; page-break-inside: avoid; display: flex; flex-direction: column; justify-content: center; overflow: hidden; }
    .label.kotak { border: .35mm solid #111; box-shadow: none; }
    .head { padding-bottom: calc(1.6mm * var(--s)); }
    .nama { line-height: 1.22; display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
    .sub { margin-top: 1mm; line-height: 1.3; }
    .meta { margin-top: 1.2mm; }
    .pajak { display: inline-block; padding: .2mm 2mm; border: .3mm solid #111; border-radius: 1mm; }
    .bar { padding-top: .5mm; min-height: 0; }
    .bar svg { max-height: var(--bar) !important; }
    .harga { line-height: 1.1; }
    .harga:not(:first-child) { margin-top: 1mm; padding-top: calc(1.4mm * var(--s)); border-top: .3mm solid #111; }
    .head:last-child { padding-bottom: 0; }
    .label > .bar:first-child { padding-top: 0; }
    .harga .rp { margin-right: 1mm; }
    .harga .satuan { margin-left: 1.5mm; }
    ${labelStyleCss(g)}
    @media print {
      body { background: #fff; }
      .bar-top { display: none; }
      .sheet { display: block; padding: 0; }
      .label { box-shadow: none !important; border-radius: 0; margin: 0 auto; break-after: page; page-break-after: always; }
      .label:last-child { break-after: auto; page-break-after: auto; }
      .label.kotak { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style></head><body>
    <div class="bar-top">
      <span class="info" id="info"></span>
      <div class="ctl">
        <label>Lebar (mm)<input type="number" id="w" min="20" max="210"></label>
        <label>Tinggi (mm)<input type="number" id="h" min="0" max="297" title="0 = otomatis"></label>
        <label>Teks (%)<input type="number" id="s" min="0" max="250" title="0 = otomatis ikut lebar kotak" placeholder="auto"></label>
        <label>Jumlah<input type="number" id="n" min="1" max="200"></label>
        <label>Susunan<select id="m" style="padding:4px 6px;font:inherit;font-size:13px;border:1px solid #cbd5e1;border-radius:6px"><option value="kertas">Banyak per kertas</option><option value="halaman">1 label per halaman</option></select></label>
        <label class="chk"><input type="checkbox" id="k"> Kotak</label>
      </div>
      <button onclick="window.print()">Cetak</button>
    </div>
    <main class="sheet" id="sheet"></main>
    <script>
      var D = ${data};
      var el = function (id) { return document.getElementById(id); };
      var num = function (id, lo, hi, def) { var v = Math.round(Number(el(id).value)); return isFinite(v) && el(id).value !== "" ? Math.min(hi, Math.max(lo, v)) : def; };
      el("w").value = D.ukuran.lebar; el("h").value = D.ukuran.tinggi; el("s").value = D.ukuran.skala || ""; el("n").value = D.ukuran.jumlah; el("k").checked = D.ukuran.kotak; el("m").value = D.ukuran.susunan;
      function render() {
        var w = num("w", 20, 210, 70), h = num("h", 0, 297, 0), s = num("s", 0, 250, 0), n = num("n", 1, 200, 1), k = el("k").checked, m = el("m").value;
        if (h > 0 && h < 15) h = 15;
        if (s > 0 && s < 20) s = 20;
        // Teks kosong/0 = otomatis: isi label (teks, barcode, jarak) ikut mengecil/membesar sesuai lebar kotak.
        var auto = s === 0; if (auto) s = Math.min(250, Math.max(20, Math.round(w / 70 * 100)));
        var root = document.documentElement.style;
        root.setProperty("--s", String(s / 100));
        root.setProperty("--w", w + "mm");
        root.setProperty("--bar", (h > 0 ? Math.max(6, h * 0.38) : 20 * s / 100) * D.barTinggi / 20 + "mm");
        // Tinggi diisi: kertas dicetak persis seukuran label (cocok untuk printer label). Kosong/0: kertas ikut printer, label di tengah.
        if (m === "kertas") {
          // Printer biasa (A4): label berjajar memenuhi kertas, pindah baris/halaman otomatis.
          el("pg").textContent = "@page { margin: 8mm; } @media print { .sheet { display: flex !important; flex-direction: row !important; flex-wrap: wrap; align-items: flex-start; justify-content: flex-start; gap: 2mm; } .label { margin: 0 !important; break-after: auto !important; page-break-after: auto !important; } }";
        } else {
          // Tinggi diisi: kertas dicetak persis seukuran label (cocok untuk printer label). Kosong/0: kertas ikut printer, label di tengah.
          el("pg").textContent = h > 0
            ? "@page { size: " + w + "mm " + h + "mm; margin: 0; } @media print { .label { width: " + (w - 1) + "mm !important; height: " + (h - 1) + "mm !important; margin: .5mm !important; } }"
            : "@page { margin: 3mm; }";
        }
        var html = "";
        for (var i = 0; i < D.labels.length; i++) {
          for (var j = 0; j < n; j++) html += D.labels[i].replace('class="label"', 'class="label' + (k ? " kotak" : "") + '"' + (h > 0 ? ' style="height:' + h + 'mm"' : ""));
        }
        el("sheet").innerHTML = html;
        var first = el("sheet").firstElementChild, hmm = h > 0 ? h : (first ? first.offsetHeight * 25.4 / 96 : 0);
        var est = "";
        if (m === "kertas" && hmm > 0) { var cols = Math.max(1, Math.floor((194 + 2) / (w + 2))), rows = Math.max(1, Math.floor((281 + 2) / (hmm + 2))); est = " \u00b7 \u00b1" + (cols * rows) + " label per kertas A4"; }
        el("info").textContent = (auto ? "Teks otomatis " + s + "% \u00b7 " : "") + (D.labels.length * n) + " label (" + n + " salinan x " + D.labels.length + " satuan) \u00b7 " + (m === "kertas" ? "berjajar dalam satu kertas" : "tiap label dicetak di halaman sendiri") + est;
      }
      ["w", "h", "s", "n", "k", "m"].forEach(function (id) { el(id).addEventListener("input", render); el(id).addEventListener("change", render); });
      render();
    </script>
  </body></html>`;
  const win = window.open("", "_blank", "width=620,height=700");
  if (!win) {
    toast.error("Popup diblokir. Izinkan popup untuk mencetak barcode.");
    return;
  }
  win.document.write(html);
  win.document.close();
  // Cetak otomatis dihapus: admin perlu sempat mengatur ukuran & jumlah di jendela pratinjau, lalu tekan Cetak.
}

type OriginData = {
  suppliers: Array<{ supplierId: number; supplierName: string; totalQtyDasar: number; receiptCount: number; lastAt: string; lastInvoice: string; lastHargaBeli: number; lastSatuan: string }>;
  history: Array<{ receiptId: number; invoiceNo: string; receivedAt: string; supplierId: number; supplierName: string; qty: number; satuan: string; qtyDasar: number; hargaBeli: number }>;
};

/** Asal barang: pemasok mana saja yang pernah memasok barang ini (dari catatan Barang Masuk Pemasok). */
function OriginModal({ item, data, onClose, onGoInvoice }: { item: Product; data: OriginData | null; onClose: () => void; onGoInvoice?: (invoiceNo: string) => void }) {
  const suppliers = data?.suppliers ?? [];
  // Dibagi per halaman (5 baris) supaya popup tidak penuh.
  const PAGE = 5;
  const [supPage, setSupPage] = useState(1);
  const [histPage, setHistPage] = useState(1);
  const supPages = Math.max(1, Math.ceil(suppliers.length / PAGE));
  const supCur = Math.min(supPage, supPages);
  const supStart = (supCur - 1) * PAGE;
  const histRows = data?.history ?? [];
  const histPages = Math.max(1, Math.ceil(histRows.length / PAGE));
  const histCur = Math.min(histPage, histPages);
  const histStart = (histCur - 1) * PAGE;
  const prices = suppliers.map((s) => s.lastHargaBeli).filter((n) => n > 0);
  const cheapest = suppliers.length > 1 && prices.length ? Math.min(...prices) : 0;
  const hasDus = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
  /** Total dalam satuan dasar, plus setara satuan kedua (mis. dus) kalau barangnya punya. */
  function qtyText(dasar: number) {
    const base = `${grouped(dasar)} ${item.satuan}`;
    return hasDus && dasar >= item.isiSatuanAlt ? `${base} (± ${grouped(Math.floor(dasar / item.isiSatuanAlt))} ${item.satuanAlt})` : base;
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-3" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-panel shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="text-lg font-extrabold">Asal Barang (Pemasok)</h3>
            <p className="text-sm text-muted">{item.nama}{item.partNumber ? ` · ${item.partNumber}` : ""}</p>
          </div>
          <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={onClose}>Tutup</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          {data === null ? <p className="py-8 text-center text-sm text-muted">Memuat data pemasok...</p> : null}
          {data && suppliers.length === 0 ? <p className="py-8 text-center text-sm text-muted">Belum ada catatan Barang Masuk Pemasok untuk barang ini.</p> : null}
          {data && suppliers.length ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="block text-[11px] text-muted">Stok sekarang</span><b>{qtyText(item.stok)}</b></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="block text-[11px] text-muted">Jumlah pemasok</span><b>{suppliers.length}</b></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="block text-[11px] text-muted">Harga beli terakhir termurah</span><b>{cheapest > 0 ? rupiah(cheapest) : "-"}</b></div>
              </div>
              <h4 className="mt-4 text-sm font-extrabold">Per pemasok{onGoInvoice ? <span className="font-normal text-muted"> · klik baris untuk membuka invoice-nya</span> : null}</h4>
              <div className="overflow-x-auto">
                <table className="mt-1 w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-muted">
                    <tr><th className="px-3 py-2 text-left">Pemasok</th><th className="px-3 py-2 text-right">Total masuk</th><th className="px-3 py-2 text-left">Terakhir masuk</th><th className="px-3 py-2 text-left">Invoice</th><th className="px-3 py-2 text-right">Harga beli terakhir</th></tr>
                  </thead>
                  <tbody>
                    {suppliers.slice(supStart, supStart + PAGE).map((s, i) => { const index = supStart + i; return (
                      <tr key={s.supplierId} className={`border-t border-line align-top ${onGoInvoice ? "cursor-pointer" : ""}`} title={onGoInvoice ? "Klik untuk membuka invoice terakhir dari pemasok ini" : undefined} onClick={onGoInvoice ? () => onGoInvoice(s.lastInvoice) : undefined}>
                        <td className={`px-3 py-2 font-semibold ${onGoInvoice ? "underline decoration-dotted underline-offset-2" : ""}`}>{s.supplierName}{index === 0 ? <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">Terbaru</span> : null}</td>
                        <td className="px-3 py-2 text-right">{qtyText(s.totalQtyDasar)}<span className="block text-[11px] text-muted">{s.receiptCount}x penerimaan</span></td>
                        <td className="whitespace-nowrap px-3 py-2">{dateOnly(s.lastAt)}</td>
                        <td className={`px-3 py-2 font-mono text-xs font-bold ${onGoInvoice ? "text-accent underline" : ""}`}>{s.lastInvoice}</td>
                        <td className={`num px-3 py-2 text-right ${cheapest > 0 && s.lastHargaBeli === cheapest ? "font-bold text-emerald-700" : ""}`}>{rupiah(s.lastHargaBeli)}<span className="block text-[11px] font-normal text-muted">per {s.lastSatuan}</span></td>
                      </tr>
                    ); })}
                  </tbody>
                </table>
                {suppliers.length > 0 ? <MiniPager page={supCur} pages={supPages} from={supStart + 1} to={Math.min(supStart + PAGE, suppliers.length)} total={suppliers.length} noun="pemasok" onPage={setSupPage} /> : null}
              </div>
              <h4 className="mt-4 text-sm font-extrabold">Riwayat penerimaan (terbaru di atas)</h4>
              <div className="overflow-x-auto">
                <table className="mt-1 w-full text-sm">
                  <tbody>
                    {data.history.slice(histStart, histStart + PAGE).map((row, i) => { const index = histStart + i; return (
                      <tr key={`${row.receiptId}-${index}`} className={`border-t border-line ${onGoInvoice ? "cursor-pointer" : ""}`} title={onGoInvoice ? "Klik untuk membuka invoice ini" : undefined} onClick={onGoInvoice ? () => onGoInvoice(row.invoiceNo) : undefined}>
                        <td className="whitespace-nowrap px-3 py-2">{dateOnly(row.receivedAt)}</td>
                        <td className="px-3 py-2 font-semibold">{row.supplierName}</td>
                        <td className={`px-3 py-2 font-mono text-xs ${onGoInvoice ? "text-accent underline" : ""}`}>{row.invoiceNo}</td>
                        <td className="px-3 py-2 text-right">{grouped(row.qty)} {row.satuan}</td>
                        <td className="num px-3 py-2 text-right">{rupiah(row.hargaBeli)}</td>
                      </tr>
                    ); })}
                  </tbody>
                </table>
                {histRows.length > 0 ? <MiniPager page={histCur} pages={histPages} from={histStart + 1} to={Math.min(histStart + PAGE, histRows.length)} total={histRows.length} noun="penerimaan" onPage={setHistPage} /> : null}
              </div>
            </>
          ) : null}
          <p className="mt-3 text-xs text-muted">Data diambil dari menu Barang Masuk Pemasok. Barang yang masuk sebelum dicatat di menu itu tidak muncul di sini.</p>
        </div>
      </div>
    </div>
  );
}
