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
  try {
    await wait(550); // tirai selesai turun
    await Promise.all([openPage(), wait(650)]);
    el.dataset.up = "true";
    await wait(650);
  } finally {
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
  await new Promise<void>((resolve) => setTimeout(resolve, 1300));
}

/** Dipanggil sesaat sebelum halaman dimuat ulang, supaya halaman login melanjutkan tirainya. */
export function keepByeCurtain(logo: string, name: string) {
  try {
    if (document.querySelector(".wc-bye")) sessionStorage.setItem(BYE_KEY, JSON.stringify({ logo, name }));
  } catch {
    /* abaikan: logo terlalu besar atau penyimpanan diblokir, tirai lanjutan dilewati */
  }
}

export function removeByeCurtain() {
  document.querySelector(".wc-bye")?.remove();
}

/** Di halaman login: tirai yang tadi menutup layar diteruskan ke atas. */
export function liftByeCurtain() {
  let saved: { logo: string; name: string } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(BYE_KEY) || "null");
    sessionStorage.removeItem(BYE_KEY);
  } catch {
    /* abaikan */
  }
  if (!saved) return;
  const el = byeElement(saved.logo, saved.name);
  el.dataset.hold = "true";
  delete document.documentElement.dataset.bye;
  setTimeout(() => { el.dataset.up = "true"; }, 350);
  setTimeout(() => el.remove(), 1100);
}
