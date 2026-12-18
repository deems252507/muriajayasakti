import { useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { HomeIcon, RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorSign } from "@/components/ui/error-sign";
import HairlineRouter from "@/components/ui/hairline-router";
import { StatusScreen } from "@/components/ui/status-screen";
import { screenOutlineClass, screenPrimaryClass } from "@/components/ui/status-screen-styles";

const FALLBACK_MESSAGE = "Terjadi kesalahan yang tidak terduga. Coba muat ulang halaman.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

/** Terjadi setelah deploy baru: tab lama masih memanggil file hasil build lama yang sudah dihapus. */
function isStaleChunkError(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(msg);
}

/** Gagal karena jaringan (bukan kesalahan program): browser offline atau permintaan ke server tidak sampai. */
function isConnectionError(error: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(msg);
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  const stale = isStaleChunkError(error);
  const connection = !stale && isConnectionError(error);
  // Error di halaman dalam aplikasi: tampil di area isi (menu samping tetap ada), bukan menutup seluruh layar.
  // Hanya "embedded" kalau kerangka menu (Shell) benar-benar tampil, yaitu error terjadi di halaman ANAK dari /_shop.
  // Kalau /_shop sendiri gagal dimuat (misal jaringan putus saat membuka aplikasi), tidak ada menu: layar penuh.
  const embedded = useRouterState({
    select: (s) => {
      const failed = s.matches.find((m) => m.status === "error");
      return Boolean(failed && failed.routeId !== "/_shop" && failed.routeId !== "__root__" && s.matches.some((m) => m.routeId === "/_shop"));
    },
  });

  useEffect(() => {
    if (!stale) return;
    // Muat ulang otomatis satu kali (penjaga supaya tidak berputar terus kalau penyebabnya lain).
    try {
      const last = Number(sessionStorage.getItem("mjs-chunk-reload") || 0);
      if (Date.now() - last > 15000) {
        sessionStorage.setItem("mjs-chunk-reload", String(Date.now()));
        window.location.reload();
      }
    } catch {
      /* abaikan */
    }
  }, [stale]);

  const description = stale
    ? "Aplikasi baru saja diperbarui. Memuat ulang halaman..."
    : connection
      ? "Keranjang dan isian yang belum disimpan tetap aman di perangkat ini. Periksa Wi-Fi atau data seluler, lalu coba lagi."
      : "Terjadi kesalahan saat membuka halaman ini.";

  return (
    <StatusScreen
      code={connection ? "Koneksi bermasalah" : "Oops"}
      visual={connection ? <HairlineRouter style={{ width: 200 }} label="Koneksi internet bermasalah" /> : <ErrorSign />}
      embedded={embedded}
      description={description}
      detail={stale || connection ? undefined : errorMessage(error)}
      actions={
        <>
          {/* Memuat ulang penuh (bukan sekadar render ulang) supaya keadaan yang rusak ikut bersih. */}
          <Button className={screenPrimaryClass} onClick={() => window.location.reload()}>
            <RotateCwIcon />
            Coba Lagi
          </Button>
          {/* Tautan biasa (bukan <Link>) sengaja: tetap jalan walau router sedang bermasalah. "/" mengarahkan sesuai peran. */}
          <Button asChild variant="outline" className={screenOutlineClass}>
            <a href="/">
              <HomeIcon />
              Ke Beranda
            </a>
          </Button>
        </>
      }
    />
  );
}
