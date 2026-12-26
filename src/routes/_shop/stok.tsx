import { createFileRoute } from "@tanstack/react-router";
import { Eye, Printer, RotateCcw } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useState } from "react";
import { useClampPage, usePersistedPage, usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { SortPicker, hideCategoryHeaders, groupsByMerek, DEFAULT_SORTS, sortLabel } from "@/components/shop/sort-picker";
import { inputClass, Panel } from "@/components/shop/shell";
import { NumberPager, SearchField } from "@/components/shop/page-ui";
import { MultiFilter } from "@/components/shop/multi-filter";
import { StockTable } from "@/components/shop/stock-table";
import { ProductDetailModal } from "@/components/shop/product-detail";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { listProducts } from "@/lib/shop/api";
import { DEFAULT_STOCK_COLUMNS, lihatDulu, printStockReport } from "@/lib/shop/print";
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
    const printSorts = printMerek.length ? ["merek", ...sorts.filter((k) => k !== "merek" && k !== "kategori" && k !== "nama" && k !== "nama_desc" && k !== "kategori_desc")] : sorts;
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
          // Pratinjau dulu dengan tombol ukuran; lebih dari 8 kolom memakai kertas melebar.
          lihatDulu(() => printStockReport(res.items, { kategori: kategori.length ? kategori.join(" + ") : "Semua Kategori", merek: printMerek.length ? printMerek.join(" + ") : "", tanggal, filter, groupByMerek: groupsByMerek(printSorts, dupOnly), groupByKategori: !hideCategoryHeaders(printSorts, dupOnly), columns }), { kunci: "ukuran-cetak-stok", melebar: columns.length > 8 });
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
  const goPage = (next: number) => {
    setPage(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <Panel>
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
        <div className="w-full"><SearchField placeholder="Cari nama barang, part number, merek, atau kategori..." value={q} onChange={(v) => { setPage(1); setQ(v); }} /></div>
        <label className="pill-ctl cursor-pointer" title="Tampilkan hanya barang dengan part number dan merek yang sama"><input type="checkbox" checked={dupOnly} onChange={(e) => { setPage(1); setDupOnly(e.target.checked); }} />Hanya yang kembar</label>
        <input className={`${inputClass} !rounded-[0.875rem] md:w-52`} inputMode="numeric" placeholder="Harga (45 / 45.000)" title="Ketik 45 atau 45.000 untuk menampilkan barang berharga Rp 45.000. Rentang: 45-60" value={harga} onChange={(e) => { setPage(1); setHarga(e.target.value); }} />
        <MultiFilter allLabel="Semua Kategori" noun="kategori" options={data?.categories ?? []} value={kategori} onChange={(next) => { setPage(1); setKategori(next); }} />
        <MultiFilter allLabel="Semua Merek" noun="merek" options={data?.mereks ?? []} extraOption={data?.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={(next) => { setPage(1); setMerek(next); }} />
        <select className={`${inputClass} !rounded-[0.875rem] md:w-44`} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">Semua Status</option>
          <option value="Aman">Aman</option>
          <option value="Menipis">Menipis</option>
          <option value="Habis">Habis</option>
        </select>
        <SortPicker value={sorts} onChange={(next) => { setPage(1); setSorts(next); }} />
        <ExpandGroup align="start">
        <ExpandButton size="md" label="Reset" icon={<RotateCcw />} onClick={() => { setQ(""); setHarga(""); setDupOnly(false); setKategori([]); setMerek([]); setStatus(""); setSorts(DEFAULT_SORTS); setPage(1); }} />
        <ExpandButton size="md" label="Cetak PDF" icon={<Printer />} onClick={() => setPrintOpen(true)} />
        </ExpandGroup>
      </div>
      <div className="mt-4 mb-3"><NumberPager page={page} total={data?.total ?? 0} perPage={data?.perPage ?? 15} unit="Data" onPage={goPage} /></div>
      <div className="overflow-x-auto">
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
      <div className="mt-3"><NumberPager page={page} total={data?.total ?? 0} perPage={data?.perPage ?? 15} unit="Data" onPage={goPage} footer /></div>
      {printOpen ? <PrintColumnsDialog selected={printCols} mereks={data?.mereks ?? []} adaTanpaMerek={data?.adaTanpaMerek ?? false} selectedMerek={merek} onCancel={() => setPrintOpen(false)} onConfirm={(keys, printMerek) => { setPrintCols(keys); setPrintOpen(false); cetakStok(keys, printMerek); }} /> : null}
      {detail ? <ProductDetailModal item={detail} showHargaBeli onClose={() => setDetail(null)} /> : null}
    </Panel>
  );
}
