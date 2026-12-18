import { Loader2, Wifi, WifiOff, Signal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNetStatus } from "@/lib/shop/use-network";
import { usePendingSaves } from "@/lib/shop/save-timeout";

/**
 * Pita status koneksi. Tiga keadaan yang jelas bagi pengguna:
 *  - Merah  : tidak ada jaringan (tombol simpan nonaktif).
 *  - Kuning : tersambung tapi lambat/tidak stabil. Kalau sedang menyimpan, dijelaskan agar TIDAK panik dan TIDAK takut dobel.
 *  - Biru   : sedang menyimpan transaksi (muncul kalau menunggu lebih dari 1,5 detik).
 *  - Hijau  : 3,5 detik setelah pulih.
 * Menempel di bawah header (--shell-header-h dari Shell) supaya tetap terlihat saat halaman digulir.
 */
export function ConnectionBanner() {
  const { status } = useNetStatus();
  const pend = usePendingSaves();
  const [pulih, setPulih] = useState(false);
  const [lama, setLama] = useState(0); // detik menunggu simpan
  const sebelumnya = useRef<typeof status>(status);

  useEffect(() => {
    const was = sebelumnya.current;
    sebelumnya.current = status;
    if (status === "online" && was !== "online") {
      setPulih(true);
      const t = window.setTimeout(() => setPulih(false), 3500);
      return () => window.clearTimeout(t);
    }
    if (status !== "online") setPulih(false);
  }, [status]);

  useEffect(() => {
    if (pend.count === 0) { setLama(0); return; }
    const tick = () => setLama(Math.floor((Date.now() - pend.since) / 1000));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [pend.count, pend.since]);

  const style = { top: "calc(var(--shell-header-h, 0px) + 8px)" };
  const base = "no-print sticky z-[15] mb-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm shadow-sm";

  if (status === "offline") {
    return (
      <div role="alert" style={style} className={`${base} border-red-300 bg-red-50 text-red-800`}>
        <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <b>Tidak ada koneksi internet.</b> Isian dan keranjang tetap tersimpan di perangkat ini. Tombol simpan dinonaktifkan sampai tersambung lagi.
        </p>
      </div>
    );
  }
  if (pend.count > 0 && lama >= 2) {
    const lambat = status === "slow" || lama >= 8;
    return (
      <div role="status" aria-live="polite" style={style} className={`${base} ${lambat ? "border-amber-300 bg-amber-50 text-amber-900" : "border-blue-200 bg-blue-50 text-blue-900"}`}>
        <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
        <p>
          <b>Sedang menyimpan… ({lama} dtk)</b>{" "}
          {lambat
            ? "Jaringan lambat, masih menunggu konfirmasi server. Tunggu sampai muncul pesan berhasil. Jangan tutup halaman. Kalau terlanjur ditekan dua kali, tidak akan tercatat dobel."
            : "Mohon tunggu, jangan tutup halaman."}
        </p>
      </div>
    );
  }
  if (status === "slow") {
    return (
      <div role="status" aria-live="polite" style={style} className={`${base} border-amber-300 bg-amber-50 text-amber-900`}>
        <Signal className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <b>Jaringan lambat.</b> Penyimpanan bisa memakan waktu lebih lama. Setelah menekan simpan, tunggu pesan berhasil sebelum melanjutkan.
        </p>
      </div>
    );
  }
  if (pulih) {
    return (
      <div role="status" style={style} className={`${base} items-center border-emerald-300 bg-emerald-50 font-semibold text-emerald-800`}>
        <Wifi className="size-4 shrink-0" aria-hidden />
        Koneksi lancar kembali.
      </div>
    );
  }
  return null;
}
