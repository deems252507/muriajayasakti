import { useState } from "react";
import { digits, grouped, rupiah } from "./format";

export type CustomLine = { qty: number; harga: number };

/**
 * Isian barang custom: Qty + (Harga satuan ATAU Total). Isi salah satu, yang lain ikut terhitung.
 * Harga satuan di database bilangan bulat, jadi kalau total tidak habis dibagi qty, harga satuan dibulatkan.
 */
export function useCustomPrice() {
  const [qtyText, setQtyText] = useState("1");
  const [hargaText, setHargaText] = useState("");
  const [totalText, setTotalText] = useState("");
  const [mode, setMode] = useState<"harga" | "total">("harga");
  const qty = Math.max(1, digits(qtyText) || 1);
  const totalIn = digits(totalText);

  let lines: CustomLine[];
  let total: number;
  let terpecah = false; // true = total yang diketik dibulatkan ke harga satuan terdekat
  let pecahInfo = "";
  if (mode === "total") {
    const harga = Math.round(totalIn / qty);
    lines = [{ qty, harga }];
    total = harga * qty;
    if (totalIn > 0 && total !== totalIn) {
      terpecah = true;
      pecahInfo = `Total ${rupiah(totalIn)} dibagi ${qty} tidak habis. Harga satuan dibulatkan jadi ${rupiah(harga)}, total jadi ${rupiah(total)}.`;
    }
  } else {
    const harga = digits(hargaText);
    total = harga * qty;
    lines = [{ qty, harga }];
  }
  return {
    qtyText,
    qty,
    total,
    lines,
    terpecah,
    pecahInfo,
    hargaValue: mode === "harga" ? (hargaText ? grouped(digits(hargaText)) : "") : lines[0].harga > 0 ? grouped(lines[0].harga) : "",
    totalValue: mode === "total" ? (totalText ? grouped(totalIn) : "") : total > 0 ? grouped(total) : "",
    onQty: (v: string) => setQtyText(String(digits(v) || "")),
    onHarga: (v: string) => { setMode("harga"); setHargaText(String(digits(v) || "")); },
    onTotal: (v: string) => { setMode("total"); setTotalText(String(digits(v) || "")); },
    reset: () => { setQtyText("1"); setHargaText(""); setTotalText(""); setMode("harga"); },
  };
}
