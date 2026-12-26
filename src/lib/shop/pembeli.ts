export type DataPembeli = { alamat?: string; telp?: string; npwp?: string; namaNpwp?: string; alamatNpwp?: string };

/** Data yang tersimpan di faktur didahulukan; yang masih kosong diambil dari data pelanggan sekarang. */
export function gabungPembeli(tersimpan: unknown, sekarang?: DataPembeli): DataPembeli {
  const lama = (tersimpan && typeof tersimpan === "object" ? tersimpan : {}) as DataPembeli;
  const ambil = (k: keyof DataPembeli) => lama[k] || sekarang?.[k] || "";
  return { alamat: ambil("alamat"), telp: ambil("telp"), npwp: ambil("npwp"), namaNpwp: ambil("namaNpwp"), alamatNpwp: ambil("alamatNpwp") };
}
