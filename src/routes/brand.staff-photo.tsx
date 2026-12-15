import { createFileRoute } from "@tanstack/react-router";

/**
 * Foto profil staf untuk avatar (daftar staf aktif, chat, grup, komentar barang).
 * Alamatnya memuat kode versi (?v=...): isi foto untuk satu alamat tidak pernah berubah, jadi browser boleh
 * menyimpannya lama dan tidak mengunduh ulang tiap polling. Foto diganti -> kode versi baru -> alamat baru.
 * Hanya untuk yang sedang login.
 */
export const Route = createFileRoute("/brand/staff-photo")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        try {
          const { staffPhotoImage } = await import("@/lib/shop/logic.server");
          const username = new URL(request.url).searchParams.get("u") ?? "";
          const result = await staffPhotoImage(request.headers.get("cookie"), username);
          if (result === "unauthorized") return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
          if (result === "missing") return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
          const etag = `"${result.version}"`;
          const headers = { etag, "cache-control": "private, max-age=31536000, immutable" };
          if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
          return new Response(new Uint8Array(result.bytes), { headers: { ...headers, "content-type": result.type } });
        } catch {
          return new Response(null, { status: 500, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
