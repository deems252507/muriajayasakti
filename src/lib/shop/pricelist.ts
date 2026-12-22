import { createServerFn } from "@tanstack/react-start";
import type { PriceCategory, PriceItem } from "./pricelist-calc";

export type PriceAction =
  | { type: "category"; category: PriceCategory }
  | { type: "item"; item: PriceItem }
  | { type: "deleteItem" | "deleteCategory"; id: number }
  | { type: "order"; table: "category" | "item"; ids: number[] }
  | { type: "access"; username: string; allowed: boolean };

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
