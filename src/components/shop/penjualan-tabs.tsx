import { Link } from "@tanstack/react-router";
import { FileText, PackageMinus, Undo2 } from "lucide-react";

/** Tab "Penjualan": Faktur Penjualan dan Retur Penjualan di satu tempat, kembaran tab Pembelian. */
export function PenjualanTabs({ active }: { active: "faktur" | "retur" | "kasir" }) {
  const base = "flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition sm:flex-none sm:px-5";
  const on = "bg-accent text-white shadow-sm";
  const off = "text-slate-600 hover:bg-slate-100";
  return (
    <nav aria-label="Penjualan" className="no-print flex gap-1 rounded-2xl border border-white/80 bg-panel p-1.5 shadow-[0_8px_30px_rgba(15,23,42,0.05)] sm:inline-flex">
      <Link to="/penjualan" aria-current={active === "faktur" ? "page" : undefined} className={`${base} ${active === "faktur" ? on : off}`}>
        <FileText className="size-4 shrink-0" />
        <span>Faktur Penjualan</span>
      </Link>
      <Link to="/retur-penjualan" search={{}} aria-current={active === "retur" ? "page" : undefined} className={`${base} ${active === "retur" ? on : off}`}>
        <PackageMinus className="size-4 shrink-0" />
        <span>Retur Penjualan</span>
      </Link>
      <Link to="/retur" aria-current={active === "kasir" ? "page" : undefined} className={`${base} ${active === "kasir" ? on : off}`}>
        <Undo2 className="size-4 shrink-0" />
        <span>Retur & Tukar Kasir</span>
      </Link>
    </nav>
  );
}
