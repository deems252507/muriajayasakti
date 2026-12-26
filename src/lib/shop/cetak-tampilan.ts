/**
 * Cetak / simpan PDF sebuah kotak detail persis seperti di layar (lewat iframe tersembunyi).
 * Tombol-tombol tidak ikut, dan isi yang tadinya harus digulir ikut tercetak semua.
 */
export async function cetakTampilan(kotak: HTMLElement, judul: string) {
  document.getElementById("cetak-tampilan")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "cetak-tampilan";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:900px;height:800px;border:0;";
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) return;
  const doc = win.document;
  const gaya = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((el) => el.outerHTML).join("");
  const salinan = kotak.cloneNode(true) as HTMLElement;
  salinan.querySelectorAll("button").forEach((b) => b.remove());
  doc.open();
  doc.write(`<!doctype html><html><head><base href="${location.origin}/">${gaya}<style>
    @page { size: A4; margin: 8mm; }
    html, body { background:#fff !important; margin:0; height:auto !important; overflow:visible !important; }
    * { -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
    [role="dialog"] { display:block !important; max-height:none !important; max-width:none !important; overflow:visible !important; box-shadow:none !important; }
    [role="dialog"] div { max-height:none !important; }
    [role="dialog"] .overflow-y-auto, [role="dialog"] .overflow-x-auto { overflow:visible !important; }
    [role="dialog"] th { background:#0b2a66 !important; color:#fff !important; border:1px solid #1e3a8a !important; }
    [role="dialog"] td { border:1px solid #bfdbfe !important; }
    tr { break-inside:avoid; }
  </style></head><body>${salinan.outerHTML}</body></html>`);
  doc.close();
  // Tunggu gaya dan gambar selesai dimuat supaya hasilnya tidak polos.
  if (doc.readyState !== "complete") await new Promise((ok) => win.addEventListener("load", ok, { once: true }));
  const judulAsal = document.title;
  document.title = judul; // dipakai sebagai nama file PDF
  win.focus();
  win.print();
  setTimeout(() => { document.title = judulAsal; }, 1000);
}
