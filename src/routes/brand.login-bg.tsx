import { createFileRoute } from "@tanstack/react-router";

/**
 * Foto latar halaman login (laptop = mendatar, hp = tegak), diambil browser lewat alamat ini
 * supaya tidak ikut membengkakkan halaman login. Alamatnya memuat kode versi (?v=...), jadi aman disimpan lama di cache.
 */
export const Route = createFileRoute("/brand/login-bg")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        try {
          const kind = new URL(request.url).searchParams.get("k") === "hp" ? "hp" : "laptop";
          const { loginBgImage } = await import("@/lib/shop/logic.server");
          const image = await loginBgImage(kind);
          if (image) {
            const etag = `"${image.version}"`;
            const headers = { etag, "cache-control": "public, max-age=31536000, immutable" };
            if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
            return new Response(new Uint8Array(image.bytes), { headers: { ...headers, "content-type": image.type } });
          }
        } catch {
          /* gagal baca foto: halaman login memakai latar bawaan */
        }
        return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
      },
    },
  },
});
