import { createFileRoute } from "@tanstack/react-router";
import { Eye, Printer, RotateCcw } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useState } from "react";
import { useClampPage, usePersistedPage, usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { SortPicker, hideCategoryHeaders, groupsByMerek, DEFAULT_SORTS, sortLabel } from "@/components/shop/sort-picker";
import { inputClass, Panel } from "@/components/shop/shell";
import { MultiFilter } from "@/components/shop/multi-filter";
import { StockTable } from "@/components/shop/stock-table";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { listProducts } from "@/lib/shop/api";
import { rupiah } from "@/lib/shop/format";
import { DEFAULT_STOCK_COLUMNS, printStockReport } from "@/lib/shop/print";
import { PrintColumnsDialog } from "@/components/shop/print-columns-dialog";
import type { Product } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/stok")({ component: StokPage });

function StokPage() {
  const [q, setQ] = usePersistedState("stok:q", "");
  const [sorts, setSorts] = usePersistedState<string[]>("stok:sorts", DEFAULT_SORTS);
  const [dupOnly, setDupOnly] = usePersistedState("stok:dupOnly", false);
  const [kategori, setKategori] = usePersistedState<string[]>("stok:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("stok:merek", []);
  const [harga, setHarga] = usePersistedState("stok:harga", "");
  const [kategoriQ, setKategoriQ] = useState("");
  const [status, setStatus] = usePersistedState("stok:status", "");
  const [page, setPage, pageReady] = usePersistedPage("stok:page", [q, dupOnly, sorts, kategori, merek, harga, status]);
  const [data, setData] = useState<{ total: number; perPage: number; items: Product[]; categories: string[]; mereks?: string[]; adaTanpaMerek?: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [detail, setDetail] = useState<Product | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printCols, setPrintCols] = usePersistedState<string[]>("stok:printCols", [...DEFAULT_STOCK_COLUMNS]);
  useClampPage(page, setPage, data?.total, data?.perPage);
  const comments = useComments("barang", (data?.items ?? []).map((i) => i.id));
  useCommentFinder("barang", (t) => { setKategori([]); setDupOnly(false); setStatus(""); setPage(1); setQ(t.label); });

  function cetakStok(columns: string[], printMerek: string[]) {
    // Kalau merek dipilih untuk cetak, PDF dikelompokkan per merek (A-Z): Toyota dulu, lalu Daihatsu, dst.
    const printSorts = printMerek.length ? ["merek", ...sorts.filter((k) => k !== "merek" && k !== "kategori" && k !== "nama" && k !== "nama_desc")] : sorts;
    void listProducts({ data: { q, dupOnly, sorts: printSorts, page: 1, kategori, merek: printMerek, status, harga, all: true } })
      .then((res) => {
        try {
          const tanggal = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
          const filter = [
            `Status: ${status || "Semua"}`,
            q.trim() ? `Pencarian: ${q.trim()}` : "",
            dupOnly ? "Hanya barang kembar" : "",
            harga.trim() ? `Harga: ${harga.trim()}` : "",
            `Urutan: ${sortLabel(printSorts)}`,
          ].filter(Boolean).join(" · ");
          printStockReport(res.items, { kategori: kategori.length ? kategori.join(" + ") : "Semua Kategori", merek: printMerek.length ? printMerek.join(" + ") : "", tanggal, filter, groupByMerek: groupsByMerek(printSorts, dupOnly), groupByKategori: !hideCategoryHeaders(printSorts, dupOnly), columns });
        } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
      })
      .catch((error: Error) => toast.error(error.message));
  }
  useEffect(() => {
    if (!pageReady) return;
    let alive = true;
    void listProducts({ data: { q, dupOnly, sorts, page, kategori, merek, status, harga } })
      .then((res) => { if (!alive) return; setLoadError(""); setData(res); })
      .catch((error: Error) => { if (alive) setLoadError(error.message || "Gagal memuat laporan stok."); });
    return () => { alive = false; };
  }, [pageReady, q, dupOnly, sorts, page, kategori, merek, status, harga]);
  // Kategori berganti -> buang merek terpilih yang tidak ada di kategori itu.
  useEffect(() => {
    if (!data?.mereks) return;
    const ada = new Set(data.mereks.map((m) => m.toLowerCase()));
    if (data.adaTanpaMerek) ada.add("tanpa merek");
    setMerek((prev) => { const next = prev.filter((m) => ada.has(m.toLowerCase())); return next.length === prev.length ? prev : next; });
  }, [data?.mereks, data?.adaTanpaMerek]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.perPage ?? 15)));
  const goPage = (next: number) => {
    setPage(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <Panel>
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
        <input className={inputClass} placeholder="Cari nama, part number, merek, atau kategori" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
        <label className="flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-line bg-white px-3 text-sm font-semibold" title="Tampilkan hanya barang dengan part number dan merek yang sama"><input type="checkbox" checked={dupOnly} onChange={(e) => { setPage(1); setDupOnly(e.target.checked); }} />Hanya yang kembar</label>
        <input className={`${inputClass} md:w-44`} inputMode="numeric" placeholder="Harga (45 / 45.000)" title="Ketik 45 atau 45.000 untuk menampilkan barang berharga Rp 45.000. Rentang: 45-60" value={harga} onChange={(e) => { setPage(1); setHarga(e.target.value); }} />
        <details className="relative min-w-[240px]" id="kategori-dropdown">
          <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 text-sm">
            <span className="truncate">
              {kategori.length === 0
                ? "Semua Kategori"
                : kategori.length <= 2
                  ? kategori.join(", ")
                  : `${kategori.length} kategori dipilih`}
            </span>
            <span className="shrink-0 text-slate-600">▾</span>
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
                const q = kategoriQ.trim().toLowerCase();
                const filtered = q ? all.filter((item) => item.toLowerCase().includes(q)) : all;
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
                  const el = document.getElementById("kategori-dropdown") as HTMLDetailsElement | null;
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
        <select className={inputClass} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">Semua Status</option>
          <option value="Aman">Aman</option>
          <option value="Menipis">Menipis</option>
          <option value="Habis">Habis</option>
        </select>
        <SortPicker value={sorts} onChange={(next) => { setPage(1); setSorts(next); }} />
        <ExpandGroup align="start">
        <ExpandButton size="md" label="Reset" icon={<RotateCcw />} onClick={() => { setQ(""); setHarga(""); setDupOnly(false); setKategori([]); setMerek([]); setKategoriQ(""); setStatus(""); setSorts(DEFAULT_SORTS); setPage(1); }} />
        <ExpandButton size="md" label="Cetak PDF" icon={<Printer />} onClick={() => setPrintOpen(true)} />
        </ExpandGroup>
      </div>
      <div className="mt-3 overflow-x-auto">
        {loadError ? <p className="mb-3 text-sm text-danger">{loadError}</p> : null}
        <StockTable
          variant="stok"
          rowProps={(item) => comments.row(item.id, item.nama)}
          items={data?.items ?? []}
          q={q}
          groupByPart={hideCategoryHeaders(sorts, dupOnly)}
          groupByMerek={groupsByMerek(sorts, dupOnly)}
          onOpen={setDetail}
          actions={(item) => (
            <ExpandGroup>
            <CommentButton kind="barang" refId={item.id} label={item.nama} mark={comments.marks[String(item.id)]} />
            <ExpandButton label="Detail" icon={<Eye />} onClick={() => setDetail(item)} />
            </ExpandGroup>
          )}
        />
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-slate-600">Menampilkan {data?.items.length ?? 0} dari {data?.total ?? 0} barang</span>
        <div className="flex items-center gap-2">
          <button className="h-11 rounded-lg border border-line px-3" disabled={page <= 1} onClick={() => goPage(page - 1)}>Sebelumnya</button>
          <span>Hal: {page}/{pages}</span>
          <button className="h-11 rounded-lg border border-line px-3" disabled={page >= pages} onClick={() => goPage(page + 1)}>Berikutnya</button>
        </div>
      </div>
      {printOpen ? <PrintColumnsDialog selected={printCols} mereks={data?.mereks ?? []} adaTanpaMerek={data?.adaTanpaMerek ?? false} selectedMerek={merek} onCancel={() => setPrintOpen(false)} onConfirm={(keys, printMerek) => { setPrintCols(keys); setPrintOpen(false); cetakStok(keys, printMerek); }} /> : null}
      {detail ? <StockDetail item={detail} onClose={() => setDetail(null)} /> : null}
    </Panel>
  );
}

function stockLabel(item: Product) {
  if (item.stok <= 0) return "HABIS";
  if (item.stokMin > 0 && item.stok <= item.stokMin) return "MENIPIS";
  return "AMAN";
}

function StockDetail({ item, onClose }: { item: Product; onClose: () => void }) {
  const label = stockLabel(item);
  const dus = item.satuanAlt && item.isiSatuanAlt > 0 ? Math.floor(item.stok / item.isiSatuanAlt) : 0;
  const sisa = item.satuanAlt && item.isiSatuanAlt > 0 ? item.stok % item.isiSatuanAlt : 0;
  const tone = label === "HABIS" ? "bg-red-100 text-red-700" : label === "MENIPIS" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800";
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-ink/40 p-0 sm:place-items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-panel p-4 sm:max-w-xl sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Detail sparepart</h2>
            <p className="text-sm text-slate-600">Informasi barang dan kondisi stok laporan</p>
          </div>
          <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${tone}`}>{label}</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Info label="Nama barang" value={item.nama} />
          <Info label="Kategori" value={item.kategori || "-"} />
          <Info label="Merek" value={item.merek || "-"} />
          <Info label="Part number" value={item.partNumber || "-"} />
          <Info label="Part number alt" value={item.partNumbersAlt || "-"} />
          <Info label="Kode pajak" value={item.kodePajak || "-"} />
          <Info label="Status pajak" value={item.pajakStatus || "-"} />
          <Info label="Status stok" value={label} />
          <Info label="Stok akhir" value={`${item.stok} ${item.satuan || "Pcs"}`} />
          <Info label="Stok minimum" value={`${item.stokMin} ${item.satuan || "Pcs"}`} />
          <Info label={`Konversi ${item.satuanAlt || "satuan kedua"}`} value={item.satuanAlt && item.isiSatuanAlt > 0 ? `${dus} ${item.satuanAlt}${sisa ? ` + ${sisa} ${item.satuan}` : ""} · 1 ${item.satuanAlt} = ${item.isiSatuanAlt} ${item.satuan}` : "-"} />
          <Info label="Harga jual" value={rupiah(item.hargaJual)} />
          <Info label={`Harga jual ${item.satuanAlt || "satuan kedua"}`} value={item.hargaJualAlt ? rupiah(item.hargaJualAlt) : "-"} />
          <Info label="Harga beli" value={rupiah(item.hargaBeli)} />
        </div>
        <div className="mt-4 rounded-xl border border-line bg-slate-50 p-3 text-sm">
          <p className="font-semibold">Status di laporan ini</p>
          <ul className="mt-2 space-y-1 text-slate-600">
            <li className={label === "HABIS" ? "font-bold text-red-700" : ""}>Habis — stok akhir 0</li>
            <li className={label === "MENIPIS" ? "font-bold text-amber-700" : ""}>Menipis — stok akhir menyentuh atau di bawah stok minimum</li>
            <li className={label === "AMAN" ? "font-bold text-emerald-700" : ""}>Aman — stok akhir di atas stok minimum</li>
          </ul>
        </div>
        {item.keterangan ? <p className="mt-3 text-sm text-slate-600">{item.keterangan}</p> : null}
        <div className="mt-4 flex justify-end">
          <button type="button" className="h-11 rounded-lg border border-line px-4 text-sm font-semibold" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2">
      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{label}</div>
      <div className="mt-1 text-sm font-medium">{value}</div>
    </div>
  );
}
