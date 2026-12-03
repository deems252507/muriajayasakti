import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { searchProducts } from "@/lib/shop/api";
import type { Product } from "@/lib/shop/types";

/**
 * Hasil cari barang dimuat per potongan (50 barang), sisanya diambil otomatis saat daftar digulir ke bawah.
 * Semua barang yang cocok tetap bisa dijangkau; hanya cara memuatnya yang bertahap supaya ringan.
 * Halaman memanggil setTotal(res.total) setiap kali hasil pertama tiba.
 */
export function useSearchPaging(q: string, hits: Product[], setHits: Dispatch<SetStateAction<Product[]>>, filter?: { kategori?: string[]; merek?: string[] }) {
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const live = useRef({ q, count: hits.length, total: 0, kategori: filter?.kategori ?? [], merek: filter?.merek ?? [] });
  live.current.kategori = filter?.kategori ?? [];
  live.current.merek = filter?.merek ?? [];
  live.current.q = q;
  live.current.count = hits.length;
  live.current.total = total;
  const busy = useRef(false);

  const loadMore = useCallback(async () => {
    const { q: asked, count, total: all, kategori, merek } = live.current;
    const key = JSON.stringify([asked, kategori, merek]);
    if (busy.current || (!asked.trim() && !kategori.length && !merek.length) || count >= all) return;
    busy.current = true;
    setLoadingMore(true);
    try {
      const res = await searchProducts({ data: { q: asked, offset: count, kategori, merek } });
      if (JSON.stringify([live.current.q, live.current.kategori, live.current.merek]) !== key) return; // kata kunci sudah berganti: buang hasil lama
      setHits((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((p) => !seen.has(p.id))];
      });
      setTotal(res.total);
    } catch {
      /* gagal memuat: bisa dicoba lagi lewat tombol atau saat digulir lagi */
    } finally {
      busy.current = false;
      setLoadingMore(false);
    }
  }, [setHits]);

  return { total, setTotal, loadingMore, loadMore };
}

/** Penanda di dasar daftar: begitu terlihat, potongan berikutnya dimuat. Tampil hanya kalau masih ada sisa. */
export function MoreHits({ paging, count, className = "" }: { paging: ReturnType<typeof useSearchPaging>; count: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { total, loadMore, loadingMore } = paging;
  const more = count > 0 && count < total;

  useEffect(() => {
    const el = ref.current;
    if (!el || !more) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMore();
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, count, loadMore]);

  if (!more) return null;
  return (
    <div ref={ref} className={`flex items-center justify-center gap-2 px-3 py-3 text-xs text-slate-600 ${className}`}>
      <span>Menampilkan {count} dari {total} barang{loadingMore ? " · memuat…" : ""}</span>
      <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="rounded-md border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700">Muat lebih banyak</button>
    </div>
  );
}
