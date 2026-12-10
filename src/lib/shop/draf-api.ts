import { createServerFn } from "@tanstack/react-start";

export const listDrafFaktur = createServerFn({ method: "GET" }).handler(async () => {
  const { listDrafFaktur: run } = await import("./logic.server");
  return run();
});

export const saveDrafFaktur = createServerFn({ method: "POST" })
  .validator((d: { id: number | null; isi: string }) => d)
  .handler(async ({ data }) => {
    const { saveDrafFaktur: run } = await import("./logic.server");
    await run(data);
  });

export const deleteDrafFaktur = createServerFn({ method: "POST" })
  .validator((d: { id: number }) => d)
  .handler(async ({ data }) => {
    const { deleteDrafFaktur: run } = await import("./logic.server");
    await run(data);
  });

export const listDraf = createServerFn({ method: "GET" })
  .validator((d: { jenis: string }) => d)
  .handler(async ({ data }) => {
    const { listDraf: run } = await import("./logic.server");
    return run(data);
  });

export const saveDraf = createServerFn({ method: "POST" })
  .validator((d: { jenis: string; id: number | null; isi: string }) => d)
  .handler(async ({ data }) => {
    const { saveDraf: run } = await import("./logic.server");
    return run(data);
  });

export const deleteDraf = createServerFn({ method: "POST" })
  .validator((d: { jenis: string; id: number }) => d)
  .handler(async ({ data }) => {
    const { deleteDraf: run } = await import("./logic.server");
    return run(data);
  });
