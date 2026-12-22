import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { ConnectionBanner } from "@/components/shop/connection-banner";
import { Shell } from "@/components/shop/shell";
import { getMe } from "@/lib/shop/api";
import { setPersistUser } from "@/lib/persist";

export const Route = createFileRoute("/_shop")({
  beforeLoad: async ({ location }: { location: { pathname: string } }) => {
    const me = await getMe();
    if (!me) throw redirect({ to: "/" });
    setPersistUser(me.username);
    // Akun yang dihentikan Admin 1 tetap di dalam aplikasi (tertutup kotak keterangan), tidak dilempar ke login.
    if (me.blocked) return { me };
    // Staf (pengecek barang) hanya boleh Daftar Sparepart, Stok Gudang (lihat saja kecuali diberi izin), Chat Staff, dan Alokasi Faktur (hanya yang diberi izin Stok Gudang).
    if (me.role === "Staf") {
      const path = location.pathname.replace(/\/+$/, "") || "/";
      const allowed = ["/barang", "/gudang", "/chat", "/pengaturan", ...(me.canGudang ? ["/alokasi"] : [])];
      if (!allowed.includes(path)) throw redirect({ to: "/barang" });
    }
    if (location.pathname.replace(/\/+$/, "") === "/daftar-harga" && !("canPriceList" in me && me.canPriceList)) {
      throw redirect({ to: "/dashboard" });
    }
    // Pengaturan sistem dan password hanya untuk Admin 1. Staf, Admin lain, dan Owner hanya mendapat halaman Nama dan Foto Akun. Kasir tidak.
    if (me.role === "Kasir" && (location.pathname.replace(/\/+$/, "") || "/") === "/pengaturan") {
      throw redirect({ to: me.role === "Kasir" ? "/kasir" : "/dashboard" });
    }
    return { me };
  },
  component: ShopLayout,
});

function ShopLayout() {
  const { me } = Route.useRouteContext();
  // Dipasang saat render (bukan hanya di beforeLoad): saat aplikasi dibuka ulang, beforeLoad bisa tidak berjalan di browser,
  // padahal nama akun harus sudah diketahui sebelum halaman membaca draf tersimpan.
  setPersistUser(me.username);
  return (
    <Shell me={me}>
      <ConnectionBanner />
      <Outlet />
    </Shell>
  );
}
