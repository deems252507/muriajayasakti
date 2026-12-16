import { X } from "lucide-react";
import type { ComponentProps } from "react";

/**
 * Kotak pencarian dengan tombol hapus teks (X). Tombol muncul kalau ada teks; Esc juga menghapus.
 * wrapClassName = kelas tata letak (lebar, jarak, col-span). className = tampilan input seperti biasa.
 */
export function SearchInput({ onClear, wrapClassName = "", buttonClassName = "", className = "", onKeyDown, ...props }: ComponentProps<"input"> & { onClear: () => void; wrapClassName?: string; buttonClassName?: string }) {
  const filled = String(props.value ?? "") !== "" && !props.disabled;
  return (
    // Grid (bukan position: relative) supaya ikon kaca pembesar milik halaman tetap tampil di atas input.
    <span className={`grid w-full grid-cols-[minmax(0,1fr)] items-center ${wrapClassName}`}>
      <input
        {...props}
        className={`${className} col-start-1 row-start-1 w-full [&::-webkit-search-cancel-button]:hidden ${filled ? "pr-11!" : ""}`}
        onKeyDown={(e) => {
          // Esc pertama menghapus teks saja; dialog di belakangnya baru tertutup pada Esc berikutnya.
          if (e.key === "Escape" && filled) { e.preventDefault(); e.stopPropagation(); onClear(); return; }
          onKeyDown?.(e);
        }}
      />
      {filled ? (
        <button
          type="button"
          title="Hapus teks pencarian (Esc)"
          aria-label="Hapus teks pencarian"
          className={`col-start-1 row-start-1 mr-1 grid size-8 place-items-center justify-self-end rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 ${buttonClassName}`}
          onClick={(e) => {
            const input = e.currentTarget.parentElement?.querySelector("input");
            onClear();
            input?.focus();
          }}
        >
          <X className="mjs-ico size-4" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
