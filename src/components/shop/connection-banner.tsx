import { Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useOnline } from "@/lib/shop/use-online";

/**
 * Pita peringatan koneksi. Merah selama offline, hijau 3,5 detik setelah tersambung lagi.
 * Menempel di bawah header (memakai --shell-header-h dari Shell) supaya tetap terlihat saat halaman digulir.
 * Catatan: navigator.onLine hanya tahu ada/tidaknya jaringan, bukan apakah internetnya benar-benar jalan.
 * Untuk jaringan yang sekadar lemot, pesan gagal di tombol simpan yang menjelaskan.
 */
export function ConnectionBanner() {
  const online = useOnline();
  const [pulih, setPulih] = useState(false);
  const sebelumnya = useRef(online);

  useEffect(() => {
    if (!online) {
      setPulih(false);
      sebelumnya.current = false;
      return;
    }
    if (!sebelumnya.current) {
      sebelumnya.current = true;
      setPulih(true);
      const t = window.setTimeout(() => setPulih(false), 3500);
      return () => window.clearTimeout(t);
    }
  }, [online]);

  const style = { top: "calc(var(--shell-header-h, 0px) + 8px)" };

  if (!online) {
    return (
      <div role="alert" style={style} className="no-print sticky z-[15] mb-3 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 shadow-sm">
        <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <b>Koneksi terputus.</b> Isian dan keranjang tetap tersimpan di perangkat ini. Tombol simpan dinonaktifkan sampai tersambung lagi.
        </p>
      </div>
    );
  }
  if (pulih) {
    return (
      <div role="status" style={style} className="no-print sticky z-[15] mb-3 flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 shadow-sm">
        <Wifi className="size-4 shrink-0" aria-hidden />
        Koneksi tersambung kembali.
      </div>
    );
  }
  return null;
}
