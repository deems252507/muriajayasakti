import { createServerFn } from "@tanstack/react-start";
import type { LabelOptions } from "./label-settings";
import type { Bank } from "@/lib/shop/types";

type ProductInput = {
  id?: number | null;
  /** Stok toko saat form edit dibuka. Stok hanya ditimpa kalau angkanya beda dari ini. */
  stokAsal?: number;
  partNumber: string;
  partNumbersAlt: string;
  nama: string;
  kategori: string;
  merek: string;
  satuan: string;
  stokMin: number;
  stok: number;
  hargaBeli: number;
  hargaJual: number;
  satuanAlt: string;
  isiSatuanAlt: number;
  hargaJualAlt: number;
  pajakStatus: string;
  kodePajak: string;
  keterangan: string;
};

export const getMe = createServerFn({ method: "GET" })
  .handler(async () => {
    const { getMe: run } = await import("./logic.server");
    return run();
  });

export const login = createServerFn({ method: "POST" })
  .validator((input: { username: string; password: string }) => {
    const username = String(input?.username ?? "").trim();
    const password = String(input?.password ?? "");
    if (!username || !password) throw new Error("Username dan password wajib diisi.");
    return { username, password };
  })
  .handler(async ({ data }) => {
    const { login: run } = await import("./logic.server");
    return run(data);
  });

export const logout = createServerFn({ method: "POST" })
  .handler(async () => {
    const { logout: run } = await import("./logic.server");
    return run();
  });

export const getDashboard = createServerFn({ method: "GET" })
  .handler(async () => {
    const { getDashboard: run } = await import("./logic.server");
    return run();
  });

export const getSalesTrend = createServerFn({ method: "GET" })
  .validator((input: { days?: number }) => ({ days: Number(input?.days ?? 7) }))
  .handler(async ({ data }) => {
    const { getSalesTrend: run } = await import("./logic.server");
    return run(data);
  });

export const searchProducts = createServerFn({ method: "GET" })
  .validator((input: { q: string; limit?: number; offset?: number; kategori?: string[]; merek?: string[] }) => ({
    q: String(input?.q ?? "").trim(),
    kategori: Array.isArray(input?.kategori) ? input.kategori.map((v) => String(v)) : [],
    merek: Array.isArray(input?.merek) ? input.merek.map((v) => String(v)) : [],
    // Hasil dimuat per potongan (default 50) dan sisanya diambil lewat offset saat daftar digulir; jumlah total ikut dikirim.
    limit: Math.min(Math.max(Number(input?.limit ?? 50) || 50, 1), 200),
    offset: Math.max(Number(input?.offset ?? 0) || 0, 0),
  }))
  .handler(async ({ data }) => {
    const { searchProducts: run } = await import("./logic.server");
    return run(data);
  });

export const listPriceHistory = createServerFn({ method: "GET" })
  .validator((input: { productId: number }) => ({ productId: Number(input?.productId) }))
  .handler(async ({ data }) => {
    const { listPriceHistory: run } = await import("./logic.server");
    return run(data);
  });

/** Ubah harga jual dari halaman pengecekan Stok Opname (hanya Admin). */
export const opnameUbahHarga = createServerFn({ method: "POST" })
  .validator((input: { productId: number; hargaJual: number; hargaJualAlt: number; lamaJual: number; lamaJualAlt: number }) => ({
    productId: Number(input?.productId),
    hargaJual: Number(input?.hargaJual),
    hargaJualAlt: Number(input?.hargaJualAlt),
    lamaJual: Number(input?.lamaJual),
    lamaJualAlt: Number(input?.lamaJualAlt),
  }))
  .handler(async ({ data }) => {
    const { opnameUbahHarga: run } = await import("./logic.server");
    return run(data);
  });

export const listProductSuppliers = createServerFn({ method: "GET" })
  .validator((input: { productId: number }) => ({ productId: Number(input?.productId) }))
  .handler(async ({ data }) => {
    const { listProductSuppliers: run } = await import("./logic.server");
    return run(data);
  });

export const listProducts = createServerFn({ method: "GET" })
  .validator((input: { q?: string; dupOnly?: boolean; dupPajak?: boolean; kategori?: string | string[]; merek?: string[]; page?: number; sort?: string; sorts?: string[]; status?: string; harga?: string; all?: boolean; tanpaHarga?: string }) => ({
    q: String(input?.q ?? "").trim(),
    harga: String(input?.harga ?? "").trim(),
    dupOnly: Boolean(input?.dupOnly),
    dupPajak: Boolean(input?.dupPajak),
    kategori: Array.isArray(input?.kategori) ? input.kategori.map((v) => String(v).trim()).filter(Boolean) : String(input?.kategori ?? "").trim(),
    merek: Array.isArray(input?.merek) ? input.merek.map((v) => String(v).trim()).filter(Boolean) : [],
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    sort: String(input?.sort ?? "nama"),
    sorts: Array.isArray(input?.sorts) ? input.sorts.map((v) => String(v)).filter(Boolean) : [],
    status: String(input?.status ?? ""),
    all: Boolean(input?.all),
    tanpaHarga: ["semua", "utama", "kedua"].includes(String(input?.tanpaHarga)) ? String(input?.tanpaHarga) : "",
  }))
  .handler(async ({ data }) => {
    const { listProducts: run } = await import("./logic.server");
    return run(data);
  });

export const saveProduct = createServerFn({ method: "POST" })
  .validator((input: ProductInput) => input)
  .handler(async ({ data }) => {
    const { saveProduct: run } = await import("./logic.server");
    return run(data);
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { deleteProduct: run } = await import("./logic.server");
    return run(data);
  });

export const importProducts = createServerFn({ method: "POST" })
  .validator((input: { rows: Record<string, string>[]; replaceStock: boolean }) => ({
    rows: Array.isArray(input?.rows) ? input.rows : [],
    replaceStock: Boolean(input?.replaceStock),
  }))
  .handler(async ({ data }) => {
    const { importProducts: run } = await import("./logic.server");
    return run(data);
  });

export const listPartners = createServerFn({ method: "GET" })
  .handler(async () => {
    const { listPartners: run } = await import("./logic.server");
    return run();
  });

export const savePartner = createServerFn({ method: "POST" })
  .validator((input: { id?: number | null; nama: string; tipe: string; telp: string; alamat: string; npwp?: string; namaNpwp?: string; alamatNpwp?: string }) => input)
  .handler(async ({ data }) => {
    const { savePartner: run } = await import("./logic.server");
    return run(data);
  });

export const deletePartner = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input.id) }))
  .handler(async ({ data }) => {
    const { deletePartner: run } = await import("./logic.server");
    return run(data);
  });

export const listMasters = createServerFn({ method: "GET" })
  .handler(async () => {
    const { listMasters: run } = await import("./logic.server");
    return run();
  });

export const listFilterBarang = createServerFn({ method: "GET" })
  .validator((input: { kategori?: string[]; q?: string }) => ({ kategori: Array.isArray(input?.kategori) ? input.kategori.map((v) => String(v)) : [], q: String(input?.q ?? "").trim() }))
  .handler(async ({ data }) => {
    const { listFilterBarang: run } = await import("./logic.server");
    return run(data);
  });

export const gudangFilterBarang = createServerFn({ method: "GET" })
  .validator((input: { kategori?: string[]; q?: string }) => ({ kategori: strList(input?.kategori), q: String(input?.q ?? "").trim() }))
  .handler(async ({ data }) => {
    const { gudangFilterBarang: run } = await import("./logic.server");
    return run(data);
  });

export const listKategoriBarang = createServerFn({ method: "GET" })
  .handler(async () => {
    const { listKategoriBarang: run } = await import("./logic.server");
    return run();
  });

export const savePajak = createServerFn({ method: "POST" })
  .validator((input: { items: { id: number; persentase: number | string; aktif?: boolean }[] }) => input)
  .handler(async ({ data }) => {
    const { savePajak: run } = await import("./logic.server");
    return run(data);
  });

export const addPajak = createServerFn({ method: "POST" })
  .validator((input: { jenis: string; persentase: number | string }) => ({
    jenis: String(input?.jenis ?? ""),
    persentase: String(input?.persentase ?? ""),
  }))
  .handler(async ({ data }) => {
    const { addPajak: run } = await import("./logic.server");
    return run(data);
  });

export const deletePajak = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { deletePajak: run } = await import("./logic.server");
    return run(data);
  });

export const saveShopProfile = createServerFn({ method: "POST" })
  .validator((input: { nama?: string; alamat?: string; telepon?: string; tagline?: string; logo?: string; icon?: string }) => ({
    nama: String(input?.nama ?? ""),
    alamat: String(input?.alamat ?? ""),
    telepon: String(input?.telepon ?? ""),
    tagline: String(input?.tagline ?? ""),
    logo: String(input?.logo ?? ""),
    icon: String(input?.icon ?? ""),
  }))
  .handler(async ({ data }) => {
    const { saveShopProfile: run } = await import("./logic.server");
    return run(data);
  });

export const getPpnSetting = createServerFn({ method: "GET" }).handler(async () => {
  const { getPpnSetting: run } = await import("./logic.server");
  return run();
});

export const savePpnSetting = createServerFn({ method: "POST" })
  .validator((input: { persen: number; mode: "none" | "include" | "exclude"; dpp11: boolean }) => ({ persen: Number(input?.persen ?? 12), mode: input?.mode === "none" || input?.mode === "exclude" ? input.mode : ("include" as const), dpp11: input?.dpp11 !== false }))
  .handler(async ({ data }) => {
    const { savePpnSetting: run } = await import("./logic.server");
    return run(data);
  });

export const getLabelBarcode = createServerFn({ method: "GET" }).handler(async () => {
  const { getLabelBarcode: run } = await import("./logic.server");
  return run();
});

export const saveLabelBarcode = createServerFn({ method: "POST" })
  .validator((input: LabelOptions) => ({ pcs: input?.pcs, dus: input?.dus, ukuran: input?.ukuran, gaya: input?.gaya }))
  .handler(async ({ data }) => {
    const { saveLabelBarcode: run } = await import("./logic.server");
    return run(data);
  });

export const publicShop = createServerFn({ method: "GET" }).handler(async () => {
  const { publicShop: run } = await import("./logic.server");
  return run();
});

export const saveBank = createServerFn({ method: "POST" })
  .validator((input: Bank & { id?: number }) => input)
  .handler(async ({ data }) => {
    const { saveBank: run } = await import("./logic.server");
    return run(data);
  });

export const listShifts = createServerFn({ method: "GET" })
  .handler(async () => {
    const { listShifts: run } = await import("./logic.server");
    return run();
  });

export const openShift = createServerFn({ method: "POST" })
  .validator((input: { shift: string; username: string; kasAwal: number }) => input)
  .handler(async ({ data }) => {
    const { openShift: run } = await import("./logic.server");
    return run(data);
  });

export const closeShift = createServerFn({ method: "POST" })
  .validator((input: { id: string; countedCash: number | null }) => input)
  .handler(async ({ data }) => {
    const { closeShift: run } = await import("./logic.server");
    return run(data);
  });

export const deleteClosedShift = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => input)
  .handler(async ({ data }) => {
    const { deleteClosedShift: run } = await import("./logic.server");
    return run(data);
  });

export const addCashMove = createServerFn({ method: "POST" })
  .validator((input: { jenis: string; jumlah: number; keterangan: string; shiftId: string }) => input)
  .handler(async ({ data }) => {
    const { addCashMove: run } = await import("./logic.server");
    return run(data);
  });

export const deleteCashMove = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input.id) }))
  .handler(async ({ data }) => {
    const { deleteCashMove: run } = await import("./logic.server");
    return run(data);
  });

export const checkout = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { checkout: run } = await import("./logic.server");
    return run(data);
  });

export const manualNota = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { manualNota: run } = await import("./logic.server");
    return run(data);
  });

export const returNota = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { returNota: run } = await import("./logic.server");
    return run(data);
  });

export const payoffBon = createServerFn({ method: "POST" })
  .validator((input: { nomor: string }) => ({ nomor: String(input.nomor ?? "") }))
  .handler(async ({ data }) => {
    const { payoffBon: run } = await import("./logic.server");
    return run(data);
  });

export const editBon = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { editBon: run } = await import("./logic.server");
    return run(data);
  });

export const editSale = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { editSale: run } = await import("./logic.server");
    return run(data);
  });

export const editManualBon = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { editManualBon: run } = await import("./logic.server");
    return run(data);
  });

export const editManual = createServerFn({ method: "POST" })
  .validator((input: {
    nomor: string;
    tujuan: string;
    keterangan: string;
    tanggal?: string;
    lines: Array<{ id: number; qty: number; jenis: string; harga?: number; productId?: number | null; isAlt?: boolean }>;
    add?: Array<{ productId?: number | null; custom?: string; satuan?: string; jenis?: string; qty: number; harga?: number; isAlt?: boolean }>;
  }) => ({
    nomor: String(input?.nomor ?? ""),
    tujuan: String(input?.tujuan ?? ""),
    keterangan: String(input?.keterangan ?? ""),
    tanggal: String(input?.tanggal ?? ""),
    lines: Array.isArray(input?.lines)
      ? input.lines.map((line) => ({
          id: Number(line.id),
          qty: Number(line.qty),
          jenis: String(line.jenis),
          ...(line.harga === undefined ? {} : { harga: Math.max(0, Number(line.harga) || 0) }),
          productId: line.productId ? Number(line.productId) : null,
          isAlt: Boolean(line.isAlt),
        }))
      : [],
    add: Array.isArray(input?.add)
      ? input.add.map((row) => ({
          productId: row.productId ? Number(row.productId) : null,
          custom: String(row.custom ?? ""),
          satuan: String(row.satuan ?? ""),
          jenis: String(row.jenis ?? "KELUAR"),
          qty: Number(row.qty),
          harga: Math.max(0, Number(row.harga) || 0),
          isAlt: Boolean(row.isAlt),
        }))
      : [],
  }))
  .handler(async ({ data }) => {
    const { editManual: run } = await import("./logic.server");
    return run(data);
  });

export const deleteRetur = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: String(input?.id ?? "") }))
  .handler(async ({ data }) => {
    const { deleteRetur: run } = await import("./logic.server");
    return run(data);
  });

export const removeInvoice = createServerFn({ method: "POST" })
  .validator((input: { nomor: string }) => ({ nomor: String(input.nomor ?? "") }))
  .handler(async ({ data }) => {
    const { removeInvoice: run } = await import("./logic.server");
    return run(data);
  });

export const hapusFaktur = createServerFn({ method: "POST" })
  .validator((input: { nomor: string }) => ({ nomor: String(input.nomor ?? "") }))
  .handler(async ({ data }) => {
    const { hapusFaktur: run } = await import("./logic.server");
    return run(data);
  });

export const findRetur = createServerFn({ method: "GET" })
  .validator((input: { nomor: string }) => ({ nomor: String(input?.nomor ?? "") }))
  .handler(async ({ data }) => {
    const { findRetur: run } = await import("./logic.server");
    return run(data);
  });

export const getInvoice = createServerFn({ method: "GET" })
  .validator((input: { nomor: string }) => ({ nomor: String(input?.nomor ?? "").trim() }))
  .handler(async ({ data }) => {
    const { getInvoice: run } = await import("./logic.server");
    return run(data);
  });

export const createSupplierReceipt = createServerFn({ method: "POST" })
  .validator((input: { invoiceNo: string; supplierId: number; receivedAt: string; tanggalFaktur?: string; notes?: string; tujuan?: "toko" | "gudang_semua" | "gudang_sekarang" | "gudang_staf"; ppnMode?: "none" | "include" | "exclude"; ppnPersen?: number; ppnDpp11?: boolean; diskonNotaPersen?: number; diskonNotaRp?: number; items: Array<{ productId: number; qty: number; satuan: string; hargaBeli: number; hargaJual?: number; diskonPersen?: number; diskonRp?: number }> }) => ({
    ppnMode: (input?.ppnMode === "include" || input?.ppnMode === "exclude" ? input.ppnMode : "none") as "none" | "include" | "exclude",
    ppnPersen: Number(input?.ppnPersen ?? 12),
    ppnDpp11: input?.ppnDpp11 !== false,
    diskonNotaPersen: Number(input?.diskonNotaPersen ?? 0),
    diskonNotaRp: Number(input?.diskonNotaRp ?? 0),
    tujuan: (input?.tujuan === "gudang_semua" || input?.tujuan === "gudang_sekarang" || input?.tujuan === "gudang_staf" ? input.tujuan : "toko") as "toko" | "gudang_semua" | "gudang_sekarang" | "gudang_staf",
    invoiceNo: String(input?.invoiceNo ?? "").trim(),
    supplierId: Number(input?.supplierId),
    receivedAt: String(input?.receivedAt ?? "").trim(),
    tanggalFaktur: String(input?.tanggalFaktur ?? "").trim(),
    notes: String(input?.notes ?? "").trim(),
    items: Array.isArray(input?.items) ? input.items.map((item) => ({ productId: Number(item.productId), qty: Number(item.qty), satuan: String(item.satuan ?? "Pcs"), hargaBeli: Number(item.hargaBeli ?? 0), hargaJual: Number(item.hargaJual ?? 0), diskonPersen: Number(item.diskonPersen ?? 0), diskonRp: Number(item.diskonRp ?? 0) })) : [],
  }))
  .handler(async ({ data }) => {
    const { createSupplierReceipt: run } = await import("./logic.server");
    return run(data);
  });

export const updateSupplierReceipt = createServerFn({ method: "POST" })
  .validator((input: { id: number; invoiceNo: string; supplierId: number; receivedAt: string; tanggalFaktur?: string; notes?: string; tujuan?: "tetap" | "toko" | "gudang_semua" | "gudang_sekarang" | "gudang_staf"; ppnMode?: "none" | "include" | "exclude"; ppnPersen?: number; ppnDpp11?: boolean; diskonNotaPersen?: number; diskonNotaRp?: number; items: Array<{ productId: number; qty: number; satuan: string; hargaBeli: number; hargaJual?: number; diskonPersen?: number; diskonRp?: number }> }) => ({
    ppnMode: (input?.ppnMode === "include" || input?.ppnMode === "exclude" ? input.ppnMode : "none") as "none" | "include" | "exclude",
    ppnPersen: Number(input?.ppnPersen ?? 12),
    ppnDpp11: input?.ppnDpp11 !== false,
    diskonNotaPersen: Number(input?.diskonNotaPersen ?? 0),
    diskonNotaRp: Number(input?.diskonNotaRp ?? 0),
    id: Number(input?.id),
    tujuan: (input?.tujuan === "toko" || input?.tujuan === "gudang_semua" || input?.tujuan === "gudang_sekarang" || input?.tujuan === "gudang_staf" ? input.tujuan : "tetap") as "tetap" | "toko" | "gudang_semua" | "gudang_sekarang" | "gudang_staf",
    invoiceNo: String(input?.invoiceNo ?? "").trim(),
    supplierId: Number(input?.supplierId),
    receivedAt: String(input?.receivedAt ?? "").trim(),
    tanggalFaktur: String(input?.tanggalFaktur ?? "").trim(),
    notes: String(input?.notes ?? "").trim(),
    items: Array.isArray(input?.items) ? input.items.map((item) => ({ productId: Number(item.productId), qty: Number(item.qty), satuan: String(item.satuan ?? "Pcs"), hargaBeli: Number(item.hargaBeli ?? 0), hargaJual: Number(item.hargaJual ?? 0), diskonPersen: Number(item.diskonPersen ?? 0), diskonRp: Number(item.diskonRp ?? 0) })) : [],
  }))
  .handler(async ({ data }) => {
    const { updateSupplierReceipt: run } = await import("./logic.server");
    return run(data);
  });

export const deleteSupplierReceipt = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { deleteSupplierReceipt: run } = await import("./logic.server");
    return run(data);
  });

export const listSupplierReceipts = createServerFn({ method: "GET" })
  .validator((input: { id?: number; q?: string; supplierId?: number | string; supplierIds?: number[]; start?: string; end?: string; basis?: "terima" | "faktur"; page?: number; all?: boolean }) => ({
    id: Number(input?.id) > 0 ? Number(input.id) : 0,
    q: String(input?.q ?? "").trim(),
    supplierId: input?.supplierId ? Number(input.supplierId) : 0,
    supplierIds: Array.isArray(input?.supplierIds) ? input.supplierIds.map(Number).filter((n) => n > 0) : [],
    start: String(input?.start ?? "").trim(),
    end: String(input?.end ?? "").trim(),
    basis: (input?.basis === "faktur" ? "faktur" : "terima") as "terima" | "faktur",
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { listSupplierReceipts: run } = await import("./logic.server");
    return run(data);
  });

/** Baris faktur pembelian yang bisa diretur (per pemasok, per faktur, atau per nama / part number barang). */
export const listReturnableLines = createServerFn({ method: "GET" })
  .validator((input: { supplierId?: number | string; receiptId?: number; q?: string }) => ({
    supplierId: input?.supplierId ? Number(input.supplierId) : 0,
    receiptId: Number(input?.receiptId) > 0 ? Number(input.receiptId) : 0,
    q: String(input?.q ?? "").trim(),
  }))
  .handler(async ({ data }) => {
    const { listReturnableLines: run } = await import("./logic.server");
    return run(data);
  });

export const createSupplierReturn = createServerFn({ method: "POST" })
  .validator((input: { supplierId: number; returnedAt: string; notes?: string; items: Array<{ receiptLineId: number; qty: number; satuan: string; dari: "toko" | "gudang"; alasan?: string }> }) => ({
    supplierId: Number(input?.supplierId),
    returnedAt: String(input?.returnedAt ?? "").trim(),
    notes: String(input?.notes ?? "").trim(),
    items: Array.isArray(input?.items) ? input.items.map((item) => ({ receiptLineId: Number(item.receiptLineId), qty: Number(item.qty), satuan: String(item.satuan ?? ""), dari: (item.dari === "gudang" ? "gudang" : "toko") as "toko" | "gudang", alasan: String(item.alasan ?? "").trim() })) : [],
  }))
  .handler(async ({ data }) => {
    const { createSupplierReturn: run } = await import("./logic.server");
    return run(data);
  });

export const deleteSupplierReturn = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { deleteSupplierReturn: run } = await import("./logic.server");
    return run(data);
  });

export const listSupplierReturns = createServerFn({ method: "GET" })
  .validator((input: { id?: number; receiptId?: number; q?: string; supplierId?: number | string; supplierIds?: number[]; start?: string; end?: string; page?: number; all?: boolean }) => ({
    id: Number(input?.id) > 0 ? Number(input.id) : 0,
    receiptId: Number(input?.receiptId) > 0 ? Number(input.receiptId) : 0,
    q: String(input?.q ?? "").trim(),
    supplierId: input?.supplierId ? Number(input.supplierId) : 0,
    supplierIds: Array.isArray(input?.supplierIds) ? input.supplierIds.map(Number).filter((n) => n > 0) : [],
    start: String(input?.start ?? "").trim(),
    end: String(input?.end ?? "").trim(),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { listSupplierReturns: run } = await import("./logic.server");
    return run(data);
  });

export const listInvoices = createServerFn({ method: "GET" })
  .validator((input: { q?: string; tujuan?: string; source?: string; status?: string; jenis?: string; start?: string; end?: string; page?: number; all?: boolean; faktur?: string }) => ({
    faktur: String(input?.faktur ?? ""),
    q: String(input?.q ?? "").trim(),
    tujuan: String(input?.tujuan ?? "").trim(),
    source: String(input?.source ?? ""),
    status: String(input?.status ?? ""),
    jenis: String(input?.jenis ?? ""),
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { listInvoices: run } = await import("./logic.server");
    return run(data);
  });

export const listHistoryItems = createServerFn({ method: "GET" })
  .validator((input: { q?: string; tujuan?: string; source?: string; status?: string; jenis?: string; start?: string; end?: string; page?: number; all?: boolean }) => ({
    q: String(input?.q ?? "").trim(),
    tujuan: String(input?.tujuan ?? "").trim(),
    source: String(input?.source ?? ""),
    status: String(input?.status ?? ""),
    jenis: String(input?.jenis ?? ""),
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { listHistoryItems: run } = await import("./logic.server");
    return run(data);
  });

export const listHistoryLines = createServerFn({ method: "GET" })
  .validator((input: { q?: string; tujuan?: string; source?: string; status?: string; jenis?: string; start?: string; end?: string }) => ({
    q: String(input?.q ?? "").trim(),
    tujuan: String(input?.tujuan ?? "").trim(),
    source: String(input?.source ?? ""),
    status: String(input?.status ?? ""),
    jenis: String(input?.jenis ?? ""),
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
  }))
  .handler(async ({ data }) => {
    const { listHistoryLines: run } = await import("./logic.server");
    return run(data);
  });

export const listBon = createServerFn({ method: "GET" })
  .validator((input: { status?: string; customer?: string; start?: string; end?: string; withItems?: boolean }) => ({
    status: String(input?.status ?? "Bon"),
    customer: String(input?.customer ?? "").trim(),
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    withItems: Boolean(input?.withItems),
  }))
  .handler(async ({ data }) => {
    const { listBon: run } = await import("./logic.server");
    return run(data);
  });

export const listTax = createServerFn({ method: "GET" })
  .validator((input: { start?: string; end?: string; kategori?: string; jenis?: string }) => ({
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    kategori: String(input?.kategori ?? ""),
    jenis: String(input?.jenis ?? ""),
  }))
  .handler(async ({ data }) => {
    const { listTax: run } = await import("./logic.server");
    return run(data);
  });

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

export const listSoldItems = createServerFn({ method: "GET" })
  .validator((input: { start?: string; end?: string; source?: string; q?: string; kategori?: string[]; merek?: string[] }) => ({
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    source: String(input?.source ?? "Kasir"),
    q: String(input?.q ?? ""),
    kategori: strList(input?.kategori),
    merek: strList(input?.merek),
  }))
  .handler(async ({ data }) => {
    const { listSoldItems: run } = await import("./logic.server");
    return run(data) as Promise<{ items: Array<Record<string, string | number>>; days: Array<Record<string, string | number>>; summary: Record<string, string | number>; categories: string[]; mereks: string[]; adaTanpaMerek: boolean }>;
  });

export type SalesNote = {
  nomor: string; tanggal: string; source: string; kasir: string; tujuan: string; metode_bayar: string; status_bayar: string; total: number; diskon: number;
  lines: Array<{ jenis: string; jumlah: number; satuan: string; harga_satuan: number; nama: string; part_number: string }>;
};

export const listSalesNotes = createServerFn({ method: "GET" })
  .validator((input: { start?: string; end?: string; source?: string; q?: string; kategori?: string[]; merek?: string[] }) => ({
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
    source: String(input?.source ?? "Kasir"),
    q: String(input?.q ?? ""),
    kategori: strList(input?.kategori),
    merek: strList(input?.merek),
  }))
  .handler(async ({ data }) => {
    const { listSalesNotes: run } = await import("./logic.server");
    return run(data) as Promise<SalesNote[]>;
  });

export const shiftLedger = createServerFn({ method: "GET" })
  .validator((input: { shiftId?: string; start?: string; end?: string }) => ({
    shiftId: String(input?.shiftId ?? ""),
    start: String(input?.start ?? ""),
    end: String(input?.end ?? ""),
  }))
  .handler(async ({ data }) => {
    const { shiftLedger: run } = await import("./logic.server");
    return run(data);
  });

export const restoreDeleted = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { restoreDeleted: run } = await import("./logic.server");
    return run(data);
  });

export const listAudit = createServerFn({ method: "GET" })
  .validator((input: { q?: string; noLogin?: boolean }) => ({
    q: String(input?.q ?? "").trim(),
    noLogin: Boolean(input?.noLogin),
  }))
  .handler(async ({ data }) => {
    const { listAudit: run } = await import("./logic.server");
    return run(data);
  });

export const getAuditProducts = createServerFn({ method: "GET" })
  .validator((input: { auditId: number }) => ({ auditId: Number(input?.auditId) }))
  .handler(async ({ data }) => {
    const { getAuditProducts: run } = await import("./logic.server");
    return run(data);
  });

export const listStaff = createServerFn({ method: "GET" })
  .handler(async () => {
    const { listStaff: run } = await import("./logic.server");
    return run();
  });

export const saveStaff = createServerFn({ method: "POST" })
  .validator((input: { username: string; name: string; role: string; shift: string; password: string; status: string; photo?: string; canManageStaff?: boolean; canGudang?: boolean; blockNote?: string; blockEstimate?: string; blockPhoto?: string; blockStyle?: string }) => ({
    blockStyle: String(input?.blockStyle ?? ""),
    blockPhoto: String(input?.blockPhoto ?? ""),
    blockNote: String(input?.blockNote ?? ""),
    blockEstimate: String(input?.blockEstimate ?? ""),
    canManageStaff: Boolean(input?.canManageStaff),
    canGudang: Boolean(input?.canGudang),
    username: String(input?.username ?? ""),
    name: String(input?.name ?? ""),
    role: String(input?.role ?? "Kasir"),
    shift: String(input?.shift ?? ""),
    password: String(input?.password ?? ""),
    status: String(input?.status ?? "Aktif"),
    photo: String(input?.photo ?? ""),
  }))
  .handler(async ({ data }) => {
    const { saveStaff: run } = await import("./logic.server");
    return run(data);
  });

export const setAccess = createServerFn({ method: "POST" })
  .validator((input: { username: string; blocked: boolean; note?: string; estimate?: string; photo?: string; style?: string }) => ({
    style: String(input?.style ?? ""),
    photo: String(input?.photo ?? ""),
    username: String(input?.username ?? ""),
    blocked: Boolean(input?.blocked),
    note: String(input?.note ?? ""),
    estimate: String(input?.estimate ?? ""),
  }))
  .handler(async ({ data }) => {
    const { setAccess: run } = await import("./logic.server");
    return run(data);
  });

export const setAccessMany = createServerFn({ method: "POST" })
  .validator((input: { usernames: string[]; blocked: boolean; note?: string; estimate?: string; photo?: string; style?: string }) => ({
    style: String(input?.style ?? ""),
    photo: String(input?.photo ?? ""),
    usernames: Array.isArray(input?.usernames) ? input.usernames.map((u) => String(u ?? "")) : [],
    blocked: Boolean(input?.blocked),
    note: String(input?.note ?? ""),
    estimate: String(input?.estimate ?? ""),
  }))
  .handler(async ({ data }) => {
    const { setAccessMany: run } = await import("./logic.server");
    return run(data);
  });

export const revealPassword = createServerFn({ method: "POST" })
  .validator((input: { username: string }) => ({ username: String(input?.username ?? "") }))
  .handler(async ({ data }) => {
    const { revealPassword: run } = await import("./logic.server");
    return run(data);
  });

export const updateOwnProfile = createServerFn({ method: "POST" })
  .validator((input: { name: string; photo?: string }) => ({
    name: String(input?.name ?? ""),
    photo: String(input?.photo ?? ""),
  }))
  .handler(async ({ data }) => {
    const { updateOwnProfile: run } = await import("./logic.server");
    return run(data);
  });

export const changeOwnPassword = createServerFn({ method: "POST" })
  .validator((input: { current: string; next: string }) => input)
  .handler(async ({ data }) => {
    const { changeOwnPassword: run } = await import("./logic.server");
    return run(data);
  });

export const exportProducts = createServerFn({ method: "GET" }).handler(async () => {
  const { exportProducts: run } = await import("./logic.server");
  return run();
});

export const chatContacts = createServerFn({ method: "GET" })
  .handler(async () => {
    const { chatContacts: run } = await import("./logic.server");
    return run();
  });

export const getBlockPhoto = createServerFn({ method: "POST" })
  .handler(async () => {
    const { getBlockPhoto: run } = await import("./logic.server");
    return run();
  });

export const presenceBeat = createServerFn({ method: "POST" })
  .handler(async () => {
    const { presenceBeat: run } = await import("./logic.server");
    return run();
  });

export const pokeStaff = createServerFn({ method: "POST" })
  .validator((input: { username: string; message: string }) => ({ username: String(input?.username ?? ""), message: String(input?.message ?? "") }))
  .handler(async ({ data }) => {
    const { pokeStaff: run } = await import("./logic.server");
    return run(data);
  });

export const chatUnread = createServerFn({ method: "GET" })
  .handler(async () => {
    const { chatUnread: run } = await import("./logic.server");
    return run();
  });

export const chatMessages = createServerFn({ method: "GET" })
  .validator((input: { with: string }) => ({ with: String(input?.with ?? "") }))
  .handler(async ({ data }) => {
    const { chatMessages: run } = await import("./logic.server");
    return run(data);
  });

export const chatSend = createServerFn({ method: "POST" })
  .validator((input: { to: string; body: string }) => ({ to: String(input?.to ?? ""), body: String(input?.body ?? "") }))
  .handler(async ({ data }) => {
    const { chatSend: run } = await import("./logic.server");
    return run(data);
  });

export const groupList = createServerFn({ method: "GET" })
  .handler(async () => {
    const { groupList: run } = await import("./logic.server");
    return run();
  });

export const groupInfo = createServerFn({ method: "GET" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { groupInfo: run } = await import("./logic.server");
    return run(data);
  });

export const groupCreate = createServerFn({ method: "POST" })
  .validator((input: { id?: number; nama: string; deskripsi?: string; members: string[] }) => ({ id: Number(input?.id ?? 0), nama: String(input?.nama ?? ""), deskripsi: String(input?.deskripsi ?? ""), members: Array.isArray(input?.members) ? input.members.map((v) => String(v)) : [] }))
  .handler(async ({ data }) => {
    const { groupCreate: run } = await import("./logic.server");
    return run(data);
  });

export const groupUpdate = createServerFn({ method: "POST" })
  .validator((input: { id?: number; nama: string; deskripsi?: string; members: string[] }) => ({ id: Number(input?.id ?? 0), nama: String(input?.nama ?? ""), deskripsi: String(input?.deskripsi ?? ""), members: Array.isArray(input?.members) ? input.members.map((v) => String(v)) : [] }))
  .handler(async ({ data }) => {
    const { groupUpdate: run } = await import("./logic.server");
    return run(data);
  });

export const groupDelete = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { groupDelete: run } = await import("./logic.server");
    return run(data);
  });

export const groupMessages = createServerFn({ method: "GET" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { groupMessages: run } = await import("./logic.server");
    return run(data);
  });

export const groupSend = createServerFn({ method: "POST" })
  .validator((input: { id: number; body: string }) => ({ id: Number(input?.id), body: String(input?.body ?? "") }))
  .handler(async ({ data }) => {
    const { groupSend: run } = await import("./logic.server");
    return run(data);
  });

export const noteList = createServerFn({ method: "GET" })
  .validator((input: { groupId: number }) => ({ groupId: Number(input?.groupId) }))
  .handler(async ({ data }) => {
    const { noteList: run } = await import("./logic.server");
    return run(data);
  });

export const noteSave = createServerFn({ method: "POST" })
  .validator((input: { groupId: number; id?: number | null; judul: string; isi: string; pinned?: boolean }) => ({ groupId: Number(input?.groupId), id: input?.id ? Number(input.id) : null, judul: String(input?.judul ?? ""), isi: String(input?.isi ?? ""), pinned: Boolean(input?.pinned) }))
  .handler(async ({ data }) => {
    const { noteSave: run } = await import("./logic.server");
    return run(data);
  });

export const noteDelete = createServerFn({ method: "POST" })
  .validator((input: { groupId: number; id: number }) => ({ groupId: Number(input?.groupId), id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { noteDelete: run } = await import("./logic.server");
    return run(data);
  });

export const chatDeleteMessage = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { chatDeleteMessage: run } = await import("./logic.server");
    return run(data);
  });

export const groupDeleteMessage = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { groupDeleteMessage: run } = await import("./logic.server");
    return run(data);
  });

export const chatDeleteMessages = createServerFn({ method: "POST" })
  .validator((input: { ids: number[] }) => ({ ids: (Array.isArray(input?.ids) ? input.ids : []).map(Number) }))
  .handler(async ({ data }) => {
    const { chatDeleteMessages: run } = await import("./logic.server");
    return run(data);
  });

export const groupDeleteMessages = createServerFn({ method: "POST" })
  .validator((input: { ids: number[] }) => ({ ids: (Array.isArray(input?.ids) ? input.ids : []).map(Number) }))
  .handler(async ({ data }) => {
    const { groupDeleteMessages: run } = await import("./logic.server");
    return run(data);
  });

export const chatClear = createServerFn({ method: "POST" })
  .validator((input: { with: string }) => ({ with: String(input?.with ?? "") }))
  .handler(async ({ data }) => {
    const { chatClear: run } = await import("./logic.server");
    return run(data);
  });

export const chatHideMessages = createServerFn({ method: "POST" })
  .validator((input: { kind: string; ids: number[] }) => ({ kind: String(input?.kind ?? "dm"), ids: (Array.isArray(input?.ids) ? input.ids : []).map(Number) }))
  .handler(async ({ data }) => {
    const { chatHideMessages: run } = await import("./logic.server");
    return run(data);
  });

export const chatHideAll = createServerFn({ method: "POST" })
  .validator((input: { kind: string; target: string }) => ({ kind: String(input?.kind ?? "dm"), target: String(input?.target ?? "") }))
  .handler(async ({ data }) => {
    const { chatHideAll: run } = await import("./logic.server");
    return run(data);
  });

export const groupClearMessages = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { groupClearMessages: run } = await import("./logic.server");
    return run(data);
  });

// ---- Chat lanjutan: lampiran, balas, ubah, bagikan data toko, sematkan, reaksi ----

export const chatThread = createServerFn({ method: "GET" })
  .validator((input: { kind: string; target: string; limit?: number; since?: number | null }) => ({
    kind: String(input?.kind ?? "dm"),
    target: String(input?.target ?? ""),
    limit: Number(input?.limit) || 40,
    since: Number(input?.since) || 0,
  }))
  .handler(async ({ data }) => {
    const { chatThread: run } = await import("./logic.server");
    return run(data);
  });

export const chatTyping = createServerFn({ method: "POST" })
  .validator((input: { kind: string; target: string; on: boolean }) => ({
    kind: String(input?.kind ?? "dm"),
    target: String(input?.target ?? ""),
    on: Boolean(input?.on),
  }))
  .handler(async ({ data }) => {
    const { chatTyping: run } = await import("./logic.server");
    return run(data);
  });

export type ChatUpload = { name: string; data: string };
export type ChatShareInput = { type: "barang" | "transaksi"; ref: string };

export const chatPost = createServerFn({ method: "POST" })
  .validator((input: { kind: string; target: string; body?: string; replyTo?: number | null; file?: ChatUpload | null; share?: ChatShareInput | null }) => ({
    kind: String(input?.kind ?? "dm"),
    target: String(input?.target ?? ""),
    body: String(input?.body ?? ""),
    replyTo: input?.replyTo ? Number(input.replyTo) : null,
    file: input?.file ? { name: String(input.file.name ?? "file"), data: String(input.file.data ?? "") } : null,
    share: input?.share ? { type: String(input.share.type ?? ""), ref: String(input.share.ref ?? "") } : null,
  }))
  .handler(async ({ data }) => {
    const { chatPost: run } = await import("./logic.server");
    return run(data);
  });

export const chatEdit = createServerFn({ method: "POST" })
  .validator((input: { kind: string; id: number; body: string }) => ({ kind: String(input?.kind ?? "dm"), id: Number(input?.id), body: String(input?.body ?? "") }))
  .handler(async ({ data }) => {
    const { chatEdit: run } = await import("./logic.server");
    return run(data);
  });

export const chatReact = createServerFn({ method: "POST" })
  .validator((input: { kind: string; id: number; emoji: string }) => ({ kind: String(input?.kind ?? "dm"), id: Number(input?.id), emoji: String(input?.emoji ?? "") }))
  .handler(async ({ data }) => {
    const { chatReact: run } = await import("./logic.server");
    return run(data);
  });

export const chatPin = createServerFn({ method: "POST" })
  .validator((input: { kind: string; id: number; pinned: boolean }) => ({ kind: String(input?.kind ?? "dm"), id: Number(input?.id), pinned: Boolean(input?.pinned) }))
  .handler(async ({ data }) => {
    const { chatPin: run } = await import("./logic.server");
    return run(data);
  });

export const chatFileGet = createServerFn({ method: "GET" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { chatFileGet: run } = await import("./logic.server");
    return run(data);
  });

export const chatSearch = createServerFn({ method: "GET" })
  .validator((input: { kind: string; target: string; q: string }) => ({ kind: String(input?.kind ?? "dm"), target: String(input?.target ?? ""), q: String(input?.q ?? "") }))
  .handler(async ({ data }) => {
    const { chatSearch: run } = await import("./logic.server");
    return run(data);
  });

export const chatShareFind = createServerFn({ method: "GET" })
  .validator((input: { type: string; q: string }) => ({ type: String(input?.type ?? "barang"), q: String(input?.q ?? "") }))
  .handler(async ({ data }) => {
    const { chatShareFind: run } = await import("./logic.server");
    return run(data);
  });

// ---- Notifikasi di luar aplikasi (Web Push) ----

export const pushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const { pushPublicKey: run } = await import("./logic.server");
  return run();
});

export const pushSubscribe = createServerFn({ method: "POST" })
  .validator((input: { endpoint: string; p256dh: string; auth: string; userAgent?: string }) => ({
    endpoint: String(input?.endpoint ?? ""),
    p256dh: String(input?.p256dh ?? ""),
    auth: String(input?.auth ?? ""),
    userAgent: String(input?.userAgent ?? ""),
  }))
  .handler(async ({ data }) => {
    const { pushSubscribe: run } = await import("./logic.server");
    return run(data);
  });

export const pushUnsubscribe = createServerFn({ method: "POST" })
  .validator((input: { endpoint: string }) => ({ endpoint: String(input?.endpoint ?? "") }))
  .handler(async ({ data }) => {
    const { pushUnsubscribe: run } = await import("./logic.server");
    return run(data);
  });

export const chatPhotos = createServerFn({ method: "GET" })
  .validator((input: { kind: string; target: string }) => ({ kind: String(input?.kind ?? "dm"), target: String(input?.target ?? "") }))
  .handler(async ({ data }) => {
    const { chatPhotos: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentSummary = createServerFn({ method: "GET" })
  .validator((input: { kind: string; refs: string[] }) => ({ kind: String(input?.kind ?? ""), refs: (Array.isArray(input?.refs) ? input.refs : []).map(String) }))
  .handler(async ({ data }) => {
    const { itemCommentSummary: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentList = createServerFn({ method: "GET" })
  .validator((input: { kind: string; ref: string; label?: string }) => ({ kind: String(input?.kind ?? ""), ref: String(input?.ref ?? ""), label: String(input?.label ?? "") }))
  .handler(async ({ data }) => {
    const { itemCommentList: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentAdd = createServerFn({ method: "POST" })
  .validator((input: { kind: string; ref: string; label?: string; body: string; parentId?: number | null }) => ({ kind: String(input?.kind ?? ""), ref: String(input?.ref ?? ""), label: String(input?.label ?? ""), body: String(input?.body ?? ""), parentId: input?.parentId ? Number(input.parentId) : null }))
  .handler(async ({ data }) => {
    const { itemCommentAdd: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentDelete = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { itemCommentDelete: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentResolve = createServerFn({ method: "POST" })
  .validator((input: { id: number; done: boolean; note?: string }) => ({ id: Number(input?.id), done: Boolean(input?.done), note: String(input?.note ?? "") }))
  .handler(async ({ data }) => {
    const { itemCommentResolve: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentInbox = createServerFn({ method: "GET" })
  .handler(async () => {
    const { itemCommentInbox: run } = await import("./logic.server");
    return run();
  });

export const itemCommentHistory = createServerFn({ method: "GET" })
  .validator((input: { scope: string; q?: string; kind?: string; status?: string; sort?: string }) => ({ scope: String(input?.scope ?? "mine"), q: String(input?.q ?? ""), kind: String(input?.kind ?? ""), status: String(input?.status ?? ""), sort: String(input?.sort ?? "new") }))
  .handler(async ({ data }) => {
    const { itemCommentHistory: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentResolveTarget = createServerFn({ method: "POST" })
  .validator((input: { kind: string; ref: string; note?: string }) => ({ kind: String(input?.kind ?? ""), ref: String(input?.ref ?? ""), note: String(input?.note ?? "") }))
  .handler(async ({ data }) => {
    const { itemCommentResolveTarget: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentDeleteTarget = createServerFn({ method: "POST" })
  .validator((input: { kind: string; ref: string; onlyDone?: boolean }) => ({ kind: String(input?.kind ?? ""), ref: String(input?.ref ?? ""), onlyDone: Boolean(input?.onlyDone) }))
  .handler(async ({ data }) => {
    const { itemCommentDeleteTarget: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentPurgeDone = createServerFn({ method: "POST" })
  .validator((input: { kind?: string }) => ({ kind: String(input?.kind ?? "") }))
  .handler(async ({ data }) => {
    const { itemCommentPurgeDone: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentRemind = createServerFn({ method: "POST" })
  .validator((input: { id: number; days?: number; date?: string; time?: string }) => ({ id: Number(input?.id), days: Number(input?.days ?? 0), date: String(input?.date ?? ""), time: String(input?.time ?? "") }))
  .handler(async ({ data }) => {
    const { itemCommentRemind: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentTrashList = createServerFn({ method: "GET" })
  .handler(async () => {
    const { itemCommentTrashList: run } = await import("./logic.server");
    return run();
  });

export const itemCommentRestore = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { itemCommentRestore: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentTrashDelete = createServerFn({ method: "POST" })
  .validator((input: { id?: number | null }) => ({ id: input?.id ? Number(input.id) : null }))
  .handler(async ({ data }) => {
    const { itemCommentTrashDelete: run } = await import("./logic.server");
    return run(data);
  });

export const itemCommentTagged = createServerFn({ method: "GET" })
  .handler(async () => {
    const { itemCommentTagged: run } = await import("./logic.server");
    return run();
  });

/* ===== Stok Opname ===== */
const opnameCats = (value: unknown) => (Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : []);
const opnameFilters = (input: { q?: string; kategori?: string[]; merek?: string[]; filter?: string; dateFrom?: string; dateTo?: string }) => ({
  q: String(input?.q ?? "").trim(),
  kategori: opnameCats(input?.kategori),
  merek: opnameCats(input?.merek),
  filter: String(input?.filter ?? "semua"),
  dateFrom: String(input?.dateFrom ?? ""),
  dateTo: String(input?.dateTo ?? ""),
});

export const opnameSummary = createServerFn({ method: "GET" })
  .validator((input: { kategori?: string[]; merek?: string[] }) => ({ kategori: opnameCats(input?.kategori), merek: opnameCats(input?.merek) }))
  .handler(async ({ data }) => {
    const { opnameSummary: run } = await import("./logic.server");
    return run(data);
  });

export const opnameList = createServerFn({ method: "GET" })
  .validator((input: { q?: string; kategori?: string[]; merek?: string[]; filter?: string; dateFrom?: string; dateTo?: string; page?: number; all?: boolean }) => ({
    ...opnameFilters(input),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { opnameList: run } = await import("./logic.server");
    return run(data);
  });

export const opnameGetItem = createServerFn({ method: "GET" })
  .validator((input: { productId: number }) => ({ productId: Number(input?.productId) }))
  .handler(async ({ data }) => {
    const { opnameGetItem: run } = await import("./logic.server");
    return run(data);
  });

export const opnameSave = createServerFn({ method: "POST" })
  .validator((input: { productId: number; fisik: number; catatan?: string; token: string; openedAt?: string; expectedStok: number }) => ({
    productId: Number(input?.productId),
    fisik: Number(input?.fisik),
    catatan: String(input?.catatan ?? ""),
    token: String(input?.token ?? ""),
    openedAt: String(input?.openedAt ?? ""),
    expectedStok: Number(input?.expectedStok),
  }))
  .handler(async ({ data }) => {
    const { opnameSave: run } = await import("./logic.server");
    return run(data);
  });

export const opnameNext = createServerFn({ method: "GET" })
  .validator((input: { productId: number; q?: string; kategori?: string[]; merek?: string[]; filter?: string }) => ({
    productId: Number(input?.productId),
    q: String(input?.q ?? "").trim(),
    kategori: opnameCats(input?.kategori),
    merek: opnameCats(input?.merek),
    filter: String(input?.filter ?? "semua"),
  }))
  .handler(async ({ data }) => {
    const { opnameNext: run } = await import("./logic.server");
    return run(data);
  });

export const opnameHistory = createServerFn({ method: "GET" })
  .validator((input: { q?: string; kategori?: string[]; productId?: number | null; onlyDiff?: boolean; belumDiterapkan?: boolean; dateFrom?: string; dateTo?: string; page?: number; all?: boolean }) => ({
    q: String(input?.q ?? "").trim(),
    kategori: opnameCats(input?.kategori),
    productId: input?.productId == null ? null : Number(input.productId),
    onlyDiff: Boolean(input?.onlyDiff),
    belumDiterapkan: Boolean(input?.belumDiterapkan),
    dateFrom: String(input?.dateFrom ?? ""),
    dateTo: String(input?.dateTo ?? ""),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { opnameHistory: run } = await import("./logic.server");
    return run(data);
  });

export const opnameSettings = createServerFn({ method: "GET" })
  .handler(async () => {
    const { opnameSettings: run } = await import("./logic.server");
    return run();
  });

export const opnameSaveSettings = createServerFn({ method: "POST" })
  .validator((input: { autoSync: boolean }) => ({ autoSync: Boolean(input?.autoSync) }))
  .handler(async ({ data }) => {
    const { opnameSaveSettings: run } = await import("./logic.server");
    return run(data);
  });

export const opnameDelete = createServerFn({ method: "POST" })
  .validator((input: { logId: number; kembalikan?: boolean }) => ({ logId: Number(input?.logId), kembalikan: Boolean(input?.kembalikan) }))
  .handler(async ({ data }) => {
    const { opnameDelete: run } = await import("./logic.server");
    return run(data);
  });

export const opnameApply = createServerFn({ method: "POST" })
  .validator((input: { logIds: number[] }) => ({ logIds: Array.isArray(input?.logIds) ? input.logIds.map(Number) : [] }))
  .handler(async ({ data }) => {
    const { opnameApply: run } = await import("./logic.server");
    return run(data);
  });

export const opnameDraftSave = createServerFn({ method: "POST" })
  .validator((input: { productId: number; lokasi: string; qty: number; unit: "base" | "alt"; catatan?: string }) => ({
    productId: Number(input?.productId),
    lokasi: String(input?.lokasi ?? ""),
    qty: Number(input?.qty),
    unit: input?.unit === "alt" ? ("alt" as const) : ("base" as const),
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { opnameDraftSave: run } = await import("./logic.server");
    return run(data);
  });

export const opnameDraftDelete = createServerFn({ method: "POST" })
  .validator((input: { draftId?: number | null; productId?: number | null; lokasi?: string }) => ({
    draftId: input?.draftId == null ? null : Number(input.draftId),
    productId: input?.productId == null ? null : Number(input.productId),
    lokasi: String(input?.lokasi ?? ""),
  }))
  .handler(async ({ data }) => {
    const { opnameDraftDelete: run } = await import("./logic.server");
    return run(data);
  });

export const opnameDraftList = createServerFn({ method: "GET" })
  .validator((input: { lokasi?: string; q?: string; kategori?: string[]; page?: number; all?: boolean }) => ({
    lokasi: String(input?.lokasi ?? ""),
    q: String(input?.q ?? "").trim(),
    kategori: opnameCats(input?.kategori),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    all: Boolean(input?.all),
  }))
  .handler(async ({ data }) => {
    const { opnameDraftList: run } = await import("./logic.server");
    return run(data);
  });

export const opnameDraftConfirm = createServerFn({ method: "POST" })
  .validator((input: { items: Array<{ productId: number; expectedStok: number; token: string }>; force?: boolean; catatan?: string; openedAt?: string }) => ({
    items: (Array.isArray(input?.items) ? input.items : []).map((it) => ({ productId: Number(it?.productId), expectedStok: Number(it?.expectedStok), token: String(it?.token ?? "") })),
    force: Boolean(input?.force),
    catatan: String(input?.catatan ?? ""),
    openedAt: String(input?.openedAt ?? ""),
  }))
  .handler(async ({ data }) => {
    const { opnameDraftConfirm: run } = await import("./logic.server");
    return run(data);
  });

export const opnameReset = createServerFn({ method: "POST" })
  .validator((input: { mode: "barang" | "filter" | "semua"; productId?: number; q?: string; kategori?: string[]; merek?: string[]; filter?: string; preview?: boolean }) => ({
    mode: input?.mode === "barang" || input?.mode === "semua" ? input.mode : ("filter" as const),
    productId: input?.productId == null ? undefined : Number(input.productId),
    q: String(input?.q ?? "").trim(),
    kategori: opnameCats(input?.kategori),
    merek: opnameCats(input?.merek),
    filter: String(input?.filter ?? "semua"),
    preview: Boolean(input?.preview),
  }))
  .handler(async ({ data }) => {
    const { opnameReset: run } = await import("./logic.server");
    return run(data);
  });

export const opnameResetInfo = createServerFn({ method: "GET" })
  .handler(async () => {
    const { opnameResetInfo: run } = await import("./logic.server");
    return run();
  });

export const opnameResetUndo = createServerFn({ method: "POST" })
  .handler(async () => {
    const { opnameResetUndo: run } = await import("./logic.server");
    return run();
  });

/* ===== Stok Gudang ===== */
type GudangQtyInput = { productId: number; qty: number; unit: "base" | "alt"; catatan?: string };
const gudangQtyInput = (input: GudangQtyInput) => ({
  productId: Number(input?.productId),
  qty: Number(input?.qty),
  unit: (input?.unit === "alt" ? "alt" : "base") as "base" | "alt",
  catatan: String(input?.catatan ?? ""),
});

export const gudangList = createServerFn({ method: "GET" })
  .validator((input: { q?: string; kategori?: string; merek?: string[]; hanyaStok?: boolean; page?: number }) => ({
    q: String(input?.q ?? "").trim(),
    kategori: String(input?.kategori ?? "").trim(),
    merek: strList(input?.merek),
    hanyaStok: Boolean(input?.hanyaStok),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
  }))
  .handler(async ({ data }) => {
    const { gudangList: run } = await import("./logic.server");
    return run(data);
  });

export const gudangSearchMaster = createServerFn({ method: "GET" })
  .validator((input: { q: string; limit?: number; kategori?: string[]; merek?: string[] }) => ({
    q: String(input?.q ?? "").trim(),
    kategori: Array.isArray(input?.kategori) ? input.kategori.map((v) => String(v).trim()).filter(Boolean).slice(0, 100) : [],
    merek: strList(input?.merek),
    limit: Math.min(Math.max(Number(input?.limit ?? 40) || 40, 1), 5000),
  }))
  .handler(async ({ data }) => {
    const { gudangSearchMaster: run } = await import("./logic.server");
    return run(data);
  });

export const gudangTambah = createServerFn({ method: "POST" })
  .validator(gudangQtyInput)
  .handler(async ({ data }) => {
    const { gudangTambah: run } = await import("./logic.server");
    return run(data);
  });

export const gudangPindah = createServerFn({ method: "POST" })
  .validator(gudangQtyInput)
  .handler(async ({ data }) => {
    const { gudangPindah: run } = await import("./logic.server");
    return run(data);
  });

export const gudangPerluCount = createServerFn({ method: "GET" }).handler(async () => {
  const { gudangPerluCount: run } = await import("./logic.server");
  return run();
});

export const gudangReqList = createServerFn({ method: "GET" }).handler(async () => {
  const { gudangReqList: run } = await import("./logic.server");
  return run();
});

export const gudangReqCount = createServerFn({ method: "GET" }).handler(async () => {
  const { gudangReqCount: run } = await import("./logic.server");
  return run();
});

export const gudangReqInbox = createServerFn({ method: "GET" }).handler(async () => {
  const { gudangReqInbox: run } = await import("./logic.server");
  return run();
});

export const gudangReqSetujui = createServerFn({ method: "POST" })
  .validator((input: { id: number; jumlah?: number }) => ({ id: Number(input?.id), jumlah: input?.jumlah == null ? undefined : Number(input.jumlah) }))
  .handler(async ({ data }) => {
    const { gudangReqSetujui: run } = await import("./logic.server");
    return run(data);
  });

export const gudangReqTolak = createServerFn({ method: "POST" })
  .validator((input: { id: number; alasan?: string }) => ({ id: Number(input?.id), alasan: String(input?.alasan ?? "") }))
  .handler(async ({ data }) => {
    const { gudangReqTolak: run } = await import("./logic.server");
    return run(data);
  });

export const gudangReqBatal = createServerFn({ method: "POST" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { gudangReqBatal: run } = await import("./logic.server");
    return run(data);
  });

export const gudangSetor = createServerFn({ method: "POST" })
  .validator(gudangQtyInput)
  .handler(async ({ data }) => {
    const { gudangSetor: run } = await import("./logic.server");
    return run(data);
  });

export const gudangLogs = createServerFn({ method: "GET" })
  .validator((input: { q?: string; tipe?: string; belumDicek?: boolean; productId?: number | null; page?: number }) => ({
    q: String(input?.q ?? "").trim(),
    tipe: String(input?.tipe ?? ""),
    belumDicek: Boolean(input?.belumDicek),
    productId: input?.productId == null ? null : Number(input.productId),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
  }))
  .handler(async ({ data }) => {
    const { gudangLogs: run } = await import("./logic.server");
    return run(data);
  });

export const gudangEdit = createServerFn({ method: "POST" })
  .validator((input: { logId: number; qty: number; unit: "base" | "alt"; catatan?: string }) => ({
    logId: Number(input?.logId),
    qty: Number(input?.qty),
    unit: (input?.unit === "alt" ? "alt" : "base") as "base" | "alt",
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { gudangEdit: run } = await import("./logic.server");
    return run(data);
  });

export const gudangHapusLog = createServerFn({ method: "POST" })
  .validator((input: { logId: number }) => ({ logId: Number(input?.logId) }))
  .handler(async ({ data }) => {
    const { gudangHapusLog: run } = await import("./logic.server");
    return run(data);
  });

export const gudangSesuaikan = createServerFn({ method: "POST" })
  .validator(gudangQtyInput)
  .handler(async ({ data }) => {
    const { gudangSesuaikan: run } = await import("./logic.server");
    return run({ ...data, catatan: data.catatan });
  });

export const gudangHapusItem = createServerFn({ method: "POST" })
  .validator((input: { productId: number; force?: boolean }) => ({ productId: Number(input?.productId), force: Boolean(input?.force) }))
  .handler(async ({ data }) => {
    const { gudangHapusItem: run } = await import("./logic.server");
    return run(data);
  });

export const gudangCek = createServerFn({ method: "POST" })
  .validator((input: { logIds: number[]; nilai?: boolean }) => ({
    logIds: Array.isArray(input?.logIds) ? input.logIds.map(Number) : [],
    nilai: input?.nilai !== false,
  }))
  .handler(async ({ data }) => {
    const { gudangCek: run } = await import("./logic.server");
    return run(data);
  });

export const gudangOpname = createServerFn({ method: "POST" })
  .validator((input: { productId: number; qty: number; unit: "base" | "alt"; expected: number; catatan?: string }) => ({
    productId: Number(input?.productId),
    qty: Number(input?.qty),
    unit: (input?.unit === "alt" ? "alt" : "base") as "base" | "alt",
    expected: Number(input?.expected),
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { gudangOpname: run } = await import("./logic.server");
    return run(data);
  });


/* ===== Stok Opname Gudang (hitungan sementara) ===== */
export const gudangOpnameList = createServerFn({ method: "GET" })
  .validator((input: { q?: string; kategori?: string; filter?: string; page?: number }) => ({
    q: String(input?.q ?? "").trim(),
    kategori: String(input?.kategori ?? "").trim(),
    filter: String(input?.filter ?? "semua"),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
  }))
  .handler(async ({ data }) => {
    const { gudangOpnameList: run } = await import("./logic.server");
    return run(data);
  });

export const gudangOpnameItem = createServerFn({ method: "GET" })
  .validator((input: { productId: number }) => ({ productId: Number(input?.productId) }))
  .handler(async ({ data }) => {
    const { gudangOpnameItem: run } = await import("./logic.server");
    return run(data);
  });

export const gudangDraftSave = createServerFn({ method: "POST" })
  .validator((input: GudangQtyInput & { lokasi: string }) => ({ ...gudangQtyInput(input), lokasi: String(input?.lokasi ?? "") }))
  .handler(async ({ data }) => {
    const { gudangDraftSave: run } = await import("./logic.server");
    return run(data);
  });

export const gudangDraftDelete = createServerFn({ method: "POST" })
  .validator((input: { draftId: number }) => ({ draftId: Number(input?.draftId) }))
  .handler(async ({ data }) => {
    const { gudangDraftDelete: run } = await import("./logic.server");
    return run(data);
  });

export const gudangDraftConfirm = createServerFn({ method: "POST" })
  .validator((input: { productId: number; expected: number; force?: boolean; catatan?: string }) => ({
    productId: Number(input?.productId),
    expected: Number(input?.expected),
    force: Boolean(input?.force),
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { gudangDraftConfirm: run } = await import("./logic.server");
    return run(data);
  });


/* ===== Alokasi Faktur (toko / gudang) ===== */
export const alokasiList = createServerFn({ method: "GET" })
  .validator((input: { filter?: string; q?: string; page?: number; supplierId?: number; start?: string; end?: string }) => ({
    filter: String(input?.filter ?? "tindakan"),
    q: String(input?.q ?? "").trim(),
    page: Math.max(1, Number(input?.page ?? 1) || 1),
    supplierId: Number(input?.supplierId) > 0 ? Number(input.supplierId) : 0,
    start: String(input?.start ?? "").trim(),
    end: String(input?.end ?? "").trim(),
  }))
  .handler(async ({ data }) => {
    const { alokasiList: run } = await import("./logic.server");
    return run(data);
  });

export const alokasiGet = createServerFn({ method: "GET" })
  .validator((input: { id: number }) => ({ id: Number(input?.id) }))
  .handler(async ({ data }) => {
    const { alokasiGet: run } = await import("./logic.server");
    return run(data);
  });

export const alokasiSave = createServerFn({ method: "POST" })
  .validator((input: { id: number; lines: Array<{ lineId: number; keGudang: number; selisih: number; selisihCatatan?: string }>; catatan?: string }) => ({
    id: Number(input?.id),
    lines: Array.isArray(input?.lines) ? input.lines.map((l) => ({ lineId: Number(l?.lineId), keGudang: Number(l?.keGudang), selisih: Number(l?.selisih ?? 0), selisihCatatan: String(l?.selisihCatatan ?? "") })) : [],
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { alokasiSave: run } = await import("./logic.server");
    return run(data);
  });

export const alokasiReview = createServerFn({ method: "POST" })
  .validator((input: { id: number; aksi: "setuju" | "kembalikan"; catatan?: string }) => ({
    id: Number(input?.id),
    aksi: input?.aksi === "kembalikan" ? ("kembalikan" as const) : ("setuju" as const),
    catatan: String(input?.catatan ?? ""),
  }))
  .handler(async ({ data }) => {
    const { alokasiReview: run } = await import("./logic.server");
    return run(data);
  });

export const alokasiInbox = createServerFn({ method: "GET" })
  .handler(async () => {
    const { alokasiInbox: run } = await import("./logic.server");
    return run();
  });


export const gudangPerluDiambil = createServerFn({ method: "GET" })
  .validator((input: { q?: string; page?: number; status?: "habis" | "menipis" | "" }) => ({ q: String(input?.q ?? "").trim(), page: Math.max(1, Math.floor(Number(input?.page ?? 1)) || 1), status: input?.status === "habis" || input?.status === "menipis" ? input.status : "" }))
  .handler(async ({ data }) => {
    const { gudangPerluDiambil: run } = await import("./logic.server");
    return run(data);
  });

export const laporanGudang = createServerFn({ method: "GET" })
  .validator((input: { hari?: number }) => ({ hari: Number(input?.hari ?? 90) || 90 }))
  .handler(async ({ data }) => {
    const { laporanGudang: run } = await import("./logic.server");
    return run(data);
  });

export type BarangTidakLaku = {
  id: number; nama: string; kode: string; partNumber: string; partNumbersAlt: string; kodePajak: string; merek: string; kategori: string; satuan: string;
  stok: number; hargaBeli: number; modal: number; terakhirKeluar: string; terakhirMasuk: string; hariDiam: number | null;
};

export const listBarangTidakLaku = createServerFn({ method: "GET" })
  .validator((input: { hari?: number; q?: string; urut?: string; kategori?: string[]; merek?: string[]; page?: number; semua?: boolean; opsi?: boolean }) => ({ hari: Number(input?.hari ?? 90), q: String(input?.q ?? ""), urut: String(input?.urut ?? "lama"), kategori: strList(input?.kategori), merek: strList(input?.merek), page: Math.max(1, Math.floor(Number(input?.page ?? 1)) || 1), semua: input?.semua === true, opsi: input?.opsi !== false }))
  .handler(async ({ data }) => {
    const { listBarangTidakLaku: run } = await import("./logic.server");
    return run(data) as Promise<{ hari: number; items: BarangTidakLaku[]; jumlah: number; modal: number; dataSejak?: string; page: number; perPage: number; terpotong: boolean; categories?: string[]; mereks?: string[]; adaTanpaMerek?: boolean }>;
  });

export const countBarangTidakLaku = createServerFn({ method: "GET" })
  .validator((input: { hari?: number }) => ({ hari: Number(input?.hari ?? 90) }))
  .handler(async ({ data }) => {
    const { countBarangTidakLaku: run } = await import("./logic.server");
    return run(data) as Promise<{ hari: number; jumlah: number; modal: number }>;
  });

// ---------- Backup & pemulihan (hanya Admin 1; logika di backup.server.ts) ----------

export const backupManifest = createServerFn({ method: "POST" })
  .validator((input: { includeChat?: boolean }) => ({ includeChat: Boolean(input?.includeChat) }))
  .handler(async ({ data }) => {
    const { backupManifest: run } = await import("./backup.server");
    return run(data);
  });

export const backupReadPage = createServerFn({ method: "POST" })
  .validator((input: { table: string; offset: number; limit: number }) => ({
    table: String(input?.table ?? ""),
    offset: Number(input?.offset ?? 0),
    limit: Number(input?.limit ?? 100),
  }))
  .handler(async ({ data }) => {
    const { backupReadPage: run } = await import("./backup.server");
    return run(data);
  });

export const restorePlan = createServerFn({ method: "POST" })
  .validator((input: { tables: string[] }) => ({ tables: Array.isArray(input?.tables) ? input.tables.map(String) : [] }))
  .handler(async ({ data }) => {
    const { restorePlan: run } = await import("./backup.server");
    return run(data);
  });

export const restoreChunk = createServerFn({ method: "POST" })
  .validator((input: { table: string; mode: "gabung" | "timpa"; rows: Record<string, unknown>[] }) => ({
    table: String(input?.table ?? ""),
    mode: (input?.mode === "timpa" ? "timpa" : "gabung") as "gabung" | "timpa",
    rows: Array.isArray(input?.rows) ? input.rows : [],
  }))
  .handler(async ({ data }) => {
    const { restoreChunk: run } = await import("./backup.server");
    return run(data);
  });

export const restoreFinalize = createServerFn({ method: "POST" }).handler(async () => {
  const { restoreFinalize: run } = await import("./backup.server");
  return run();
});

export const logBackup = createServerFn({ method: "POST" })
  .validator((input: { kind: "export" | "restore"; tables: number; rows: number; bytes: number; encrypted: boolean; note?: string }) => ({
    kind: (input?.kind === "restore" ? "restore" : "export") as "export" | "restore",
    tables: Number(input?.tables ?? 0),
    rows: Number(input?.rows ?? 0),
    bytes: Number(input?.bytes ?? 0),
    encrypted: Boolean(input?.encrypted),
    note: String(input?.note ?? ""),
  }))
  .handler(async ({ data }) => {
    const { logBackup: run } = await import("./backup.server");
    return run(data);
  });

export const getBackupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { getBackupStatus: run } = await import("./backup.server");
  return run();
});

export const getLoginBg = createServerFn({ method: "GET" }).handler(async () => {
  const { getLoginBg: run } = await import("./logic.server");
  return run();
});

export const saveLoginBg = createServerFn({ method: "POST" })
  .validator((input: { laptop: string | null; hp: string | null }) => ({
    laptop: input?.laptop == null ? null : String(input.laptop),
    hp: input?.hp == null ? null : String(input.hp),
  }))
  .handler(async ({ data }) => {
    const { saveLoginBg: run } = await import("./logic.server");
    return run(data);
  });

export const returFaktur = createServerFn({ method: "POST" })
  .validator((input: { nomor: string; alasan: string; items: Array<{ id: number; qty: number }> }) => input)
  .handler(async ({ data }) => {
    const { returFaktur: run } = await import("./logic.server");
    return run(data);
  });

export const simpanFaktur = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown>) => input)
  .handler(async ({ data }) => {
    const { simpanFaktur: run } = await import("./logic.server");
    return run(data);
  });

export const listReturFaktur = createServerFn({ method: "GET" })
  .validator((input: { q: string; start: string; end: string; page: number }) => input)
  .handler(async ({ data }) => {
    const { listReturFaktur: run } = await import("./logic.server");
    return run(data);
  });

export const rekeningFaktur = createServerFn({ method: "GET" }).handler(async () => {
  const { rekeningFaktur: run } = await import("./logic.server");
  return run();
});
