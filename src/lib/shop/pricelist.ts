import { createServerFn } from "@tanstack/react-start";
import type { PriceCategory, PriceItem } from "./pricelist-calc";

export type PriceAction =
  | { type: "category"; category: PriceCategory }
  | { type: "item"; item: PriceItem }
  | { type: "deleteItem" | "deleteCategory"; id: number }
  | { type: "deleteItems"; ids: number[] }
  | { type: "applyPct" | "restorePct"; ids: number[] }
  | { type: "order"; table: "category" | "item"; ids: number[] }
  | { type: "access"; username: string; allowed: boolean }
  | { type: "import"; productIds: number[]; categoryId: number; mode: "jual" | "modal" }
  | { type: "decide"; approve: boolean; rows: { id: number; unit: number; pack: number }[] };

export const searchSparepart = createServerFn({ method: "POST" })
  .validator((input: { q: string; kategori: string[] }) => ({ q: String(input?.q ?? ""), kategori: Array.isArray(input?.kategori) ? input.kategori.map(String) : [] }))
  .handler(async ({ data }) => {
    const { cari } = await import("./pricelist.server");
    return cari(data);
  });

export const loadPriceList = createServerFn({ method: "GET" }).handler(async () => {
  const { load } = await import("./pricelist.server");
  return load();
});

export const savePriceList = createServerFn({ method: "POST" })
  .validator((input: PriceAction) => input)
  .handler(async ({ data }) => {
    const { save } = await import("./pricelist.server");
    return save(data);
  });
