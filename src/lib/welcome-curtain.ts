const UP_EVENT = "mjs-curtain-up";

function holdPage() {
  document.documentElement.dataset.curtain = "1";
}

function releasePage() {
  if (!document.documentElement.dataset.curtain) return;
  delete document.documentElement.dataset.curtain;
  window.dispatchEvent(new Event(UP_EVENT));
}

/** Jalankan setelah tirai mulai terbuka (langsung bila tidak ada tirai). Mengembalikan fungsi pembatal. */
export function afterCurtain(run: () => void) {
  if (typeof document === "undefined" || !document.documentElement.dataset.curtain) {
    run();
    return () => {};
  }
  window.addEventListener(UP_EVENT, run, { once: true });
  return () => window.removeEventListener(UP_EVENT, run);
}

/**
 * Tirai "Selamat datang" setelah login. Ditempel langsung ke body supaya tetap ada
 * saat halaman login diganti dashboard di belakangnya.
 */
export async function welcomeCurtain(logo: string, name: string, openPage: () => Promise<unknown>) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    await openPage();
    return;
  }
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const el = document.createElement("div");
  el.className = "wc";
  el.setAttribute("role", "status");
  const img = document.createElement("img");
  img.src = logo;
  img.alt = "";
  const hello = document.createElement("p");
  hello.textContent = "Selamat datang";
  const who = document.createElement("strong");
  who.textContent = name;
  const line = document.createElement("span");
  el.append(img, hello, who, line);
  document.body.append(el);
  holdPage();
  try {
    await wait(850); // tirai selesai turun
    await Promise.all([openPage(), wait(1550)]); // tulisan tampil sampai selesai, lalu jeda sebentar
    el.dataset.up = "true";
    await wait(300); // bagian bawah layar sudah terlihat: animasi dashboard baru dimulai
    releasePage();
    await wait(700);
  } finally {
    releasePage();
    el.remove();
  }
}

const BYE_KEY = "mjs-bye";

function byeElement(logo: string, name: string) {
  const el = document.createElement("div");
  el.className = "wc wc-bye";
  el.setAttribute("role", "status");
  const img = document.createElement("img");
  img.src = logo;
  img.alt = "";
  img.decoding = "sync";
  const hello = document.createElement("p");
  hello.textContent = "Sampai jumpa";
  const who = document.createElement("strong");
  who.textContent = name;
  el.append(img, hello, who, document.createElement("span"));
  document.body.append(el);
  return el;
}

/** Keluar: tirai naik dari bawah sampai menutup layar. */
export async function byeCurtain(logo: string, name: string) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  byeElement(logo, name);
  await new Promise<void>((resolve) => setTimeout(resolve, 850)); // tirai selesai naik
  holdPage(); // jalur gulir ikut digelapkan
  await new Promise<void>((resolve) => setTimeout(resolve, 1150));
}

/** Dipanggil sesaat sebelum halaman dimuat ulang, supaya halaman login melanjutkan tirainya. */
/** Gambar yang sudah tampil disalin menjadi data URL, supaya halaman baru tidak perlu mengunduh logo lagi. */
function inlineImage(img: HTMLImageElement | null, fallback: string) {
  if (!img?.complete || !img.naturalWidth) return fallback;
  try {
    const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    return fallback;
  }
}

export function keepByeCurtain(logo: string, name: string) {
  try {
    const curtain = document.querySelector(".wc-bye");
    if (curtain) sessionStorage.setItem(BYE_KEY, JSON.stringify({ logo: inlineImage(curtain.querySelector("img"), logo), name }));
  } catch {
    /* abaikan: logo terlalu besar atau penyimpanan diblokir, tirai lanjutan dilewati */
  }
}

export function removeByeCurtain() {
  document.querySelector(".wc-bye")?.remove();
  releasePage();
}

/**
 * Di halaman login: tirai yang tadi menutup layar diteruskan ke atas.
 * Tirai itu sudah dipasang sejak awal halaman dimuat (skrip kecil di __root.tsx), jadi tulisan
 * "Sampai jumpa" tidak hilang saat halaman dimuat ulang. Di sini tirai hanya diangkat.
 */
export function liftByeCurtain() {
  let saved: { logo: string; name: string } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(BYE_KEY) || "null");
    sessionStorage.removeItem(BYE_KEY);
  } catch {
    /* abaikan */
  }
  let el = document.querySelector<HTMLElement>(".wc-bye");
  if (!el) {
    delete document.documentElement.dataset.bye;
    if (!saved) return;
    el = byeElement(saved.logo, saved.name);
  }
  if (el.dataset.up === "true") return;
  const curtain = el;
  curtain.dataset.hold = "true";
  delete document.documentElement.dataset.bye;
  holdPage();
  setTimeout(() => { curtain.dataset.up = "true"; }, 400);
  setTimeout(releasePage, 700);
  setTimeout(() => curtain.remove(), 1450);
}
