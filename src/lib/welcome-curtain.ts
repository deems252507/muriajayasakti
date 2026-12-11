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
