/* Service worker Muria Jaya Sakti: (1) menerima notifikasi chat saat aplikasi tertutup,
 * (2) menyimpan berkas statis supaya aplikasi cepat dibuka saat jaringan lelet, (3) menampilkan halaman
 * cadangan /offline.html kalau halaman tidak bisa dimuat karena offline.
 *
 * Sengaja SEMPIT demi keamanan data toko: tidak pernah menyimpan halaman (HTML) atau jawaban server
 * (/_serverFn, /api, dst), hanya berkas bergambar/skrip/gaya yang namanya sudah berhash di /assets/.
 * Permintaan selain itu dilewatkan apa adanya ke jaringan. Naikkan CACHE_VERSION kalau isi cache perlu dibuang. */
const CACHE_VERSION = "v3";
const CACHE = "mjs-static-" + CACHE_VERSION;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/brand/icon-192.png"];
const MAX_ASSETS = 200;
let lastRefresh = 0;

self.addEventListener("install", (event) => {
  // Gagal menyimpan cache (penyimpanan penuh, dll.) tidak boleh menggagalkan pemasangan: notifikasi harus tetap jalan.
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(PRECACHE.map((u) => fetch(new Request(u, { cache: "reload" })).then((r) => (r.ok ? cache.put(u, r) : undefined))))).catch(() => undefined).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.indexOf("mjs-static-") === 0 && n !== CACHE).map((n) => caches.delete(n)));
      } catch (e) { /* abaikan */ }
      await self.clients.claim();
    })(),
  );
});

async function trimAssets(cache) {
  const keys = await cache.keys();
  const assets = keys.filter((k) => new URL(k.url).pathname.indexOf("/assets/") === 0);
  for (const k of assets.slice(0, Math.max(0, assets.length - MAX_ASSETS))) await cache.delete(k);
}

async function assetCacheFirst(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  const type = res.headers.get("content-type") || "";
  // Hanya jawaban utuh yang benar: bukan 404, bukan 206 (sebagian), bukan halaman HTML yang menyamar sebagai berkas.
  if (res.status === 200 && res.type === "basic" && type.indexOf("text/html") === -1) {
    event.waitUntil(cache.put(req, res.clone()).then(() => trimAssets(cache)).catch(() => undefined));
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // Membuka halaman: selalu lewat jaringan. Hanya kalau jaringan benar-benar gagal, tampilkan halaman cadangan.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then((res) => {
        // Saat online, perbarui halaman cadangan di latar (paling sering tiap 6 jam) supaya perubahan tampilannya ikut terpasang.
        if (Date.now() - lastRefresh > 6 * 3600 * 1000) {
          lastRefresh = Date.now();
          event.waitUntil(
            fetch(new Request(OFFLINE_URL, { cache: "reload" }))
              .then(async (r) => { if (r.ok) (await caches.open(CACHE)).put(OFFLINE_URL, r); })
              .catch(() => undefined),
          );
        }
        return res;
      }).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error()),
    );
    return;
  }

  // Berkas cadangan yang sudah disimpan saat pemasangan (logo untuk halaman offline): jaringan dulu, cache kalau gagal.
  if (PRECACHE.indexOf(url.pathname) !== -1) {
    event.respondWith(fetch(req).catch(async () => (await caches.match(req)) || Response.error()));
    return;
  }

  // Berkas hasil build (nama berhash, isinya tidak pernah berubah): cache dulu, jaringan sebagai cadangan.
  if (url.pathname.indexOf("/assets/") === 0) {
    event.respondWith(assetCacheFirst(event));
  }
});

// Safari (iPhone/Mac) wajib menampilkan notifikasi untuk setiap push; browser lain boleh diam
// kalau aplikasi sedang terbuka (aplikasi sendiri sudah membunyikan dan menampilkan pesan).
const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(self.navigator.userAgent || "");

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Pesan baru", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (!isSafari && wins.some((c) => c.visibilityState === "visible")) return;
      // Pesan beruntun dari percakapan yang sama digabung: "Nama (3 pesan)" dengan beberapa baris terakhir.
      const tag = data.tag || "mjs-chat";
      let lines = [];
      let count = 0;
      try {
        const prev = await self.registration.getNotifications({ tag });
        for (const n of prev) {
          const d = n.data || {};
          if (Array.isArray(d.lines) && d.lines.length > lines.length) lines = d.lines;
          count = Math.max(count, Number(d.count) || 1);
        }
      } catch (e) { /* abaikan */ }
      const baseTitle = data.title || "Pesan baru";
      const bodyText = data.body || "";
      lines = [...lines, bodyText].slice(-5);
      count += 1;
      await self.registration.showNotification(count > 1 ? baseTitle + " (" + count + " pesan)" : baseTitle, {
        body: count > 1 ? lines.join("\n") : bodyText,
        tag,
        renotify: true,
        icon: "/brand/shop-icon",
        badge: "/brand/shop-icon?badge=1",
        // Komentar: satu getar pendek. Pola 3 getar cepat terasa seperti detak jantung di Android.
        vibrate: data.soft ? [220] : data.mention ? [200, 80, 200, 80, 200] : [120, 60, 120],
        requireInteraction: Boolean(data.mention) && !data.soft,
        actions: [{ action: "open", title: "Buka" }, { action: "reply", title: "Balas" }],
        data: { target: data.target || "", lines, count, reply: false },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.target) || "";
  const reply = event.action === "reply";
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of wins) {
        if ("focus" in client) {
          await client.focus();
          client.postMessage({ type: "open-chat", target, reply });
          return;
        }
      }
      if (target === "g:persetujuan") {
        // Permintaan pindah stok Gudang -> Toko: buka tab Persetujuan.
        await self.clients.openWindow("/gudang?tab=persetujuan");
        return;
      }
      if (target.indexOf("r:") === 0) {
        // Alokasi faktur: buka faktur yang dimaksud (r:ID).
        await self.clients.openWindow("/alokasi?faktur=" + encodeURIComponent(target.slice(2)));
        return;
      }
      if (target.indexOf("c:") === 0 || target.indexOf("b:") === 0) {
        // Komentar: buka aplikasi; jendela komentar bagian itu terbuka otomatis (c:jenis:nomor).
        const key = target.indexOf("b:") === 0 ? "barang:" + target.slice(2) : target.slice(2);
        const routes = { barang: "/barang", nota: "/riwayat", mitra: "/mitra", masuk: "/pemasok", retur: "/retur", shift: "/kas" };
        await self.clients.openWindow((routes[key.split(":")[0]] || "/dashboard") + "#komentar=" + encodeURIComponent(key));
        return;
      }
      await self.clients.openWindow("/chat" + (target ? "#open=" + encodeURIComponent(target) + (reply ? "&reply=1" : "") : ""));
    })(),
  );
});
