import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon, HomeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/ui/status-screen";
import { screenOutlineClass, screenPrimaryClass } from "@/components/ui/status-screen-styles";

/**
 * Halaman 404. Alur tombolnya mengikuti aplikasi:
 *  - "Ke Beranda" membuka "/", yang sudah mengatur tujuan sesuai peran (Staf -> Daftar Sparepart, lainnya -> Dashboard)
 *    dan menampilkan halaman masuk kalau belum login.
 *  - "Kembali" ke halaman sebelumnya (kalau tidak ada riwayat, ke Beranda).
 */
export function NotFound() {
  const router = useRouter();
  return (
    <StatusScreen
      code="404"
      description="Halaman yang Anda cari tidak ada atau sudah dipindahkan."
      actions={
        <>
          <Button asChild className={screenPrimaryClass}>
            <Link to="/">
              <HomeIcon />
              Ke Beranda
            </Link>
          </Button>
          <Button
            variant="outline"
            className={screenOutlineClass}
            onClick={() => {
              if (window.history.length > 1) window.history.back();
              else void router.navigate({ to: "/" });
            }}
          >
            <ArrowLeftIcon />
            Kembali
          </Button>
        </>
      }
    />
  );
}
