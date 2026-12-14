// Ringkas log pengukur byte (MJS_XFER_LOG=1). Pemakaian:  node scripts/xfer-summary.mjs < log-vercel.txt
// Mencari baris JSON {"xfer":1,...} di input mana pun (teks log atau ekspor JSON), lalu menjumlah per query.
import { createInterface } from "node:readline";

const byQuery = new Map();
let total = 0;
let calls = 0;
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  for (const m of line.matchAll(/\{[^{}]*"xfer":1[^{}]*\}/g)) {
    try {
      const r = JSON.parse(m[0].replace(/\\"/g, '"'));
      const e = byQuery.get(r.q) ?? { calls: 0, rows: 0, bytes: 0 };
      e.calls += 1;
      e.rows += r.n;
      e.bytes += r.b;
      byQuery.set(r.q, e);
      total += r.b;
      calls += 1;
    } catch {
      /* baris rusak dilewati */
    }
  }
});
rl.on("close", () => {
  const kb = (n) => (n / 1024).toFixed(1).padStart(10);
  console.log(`Total: ${calls} query, ${(total / 1024 / 1024).toFixed(2)} MB (perkiraan dari JSON hasil)\n`);
  console.log("      KB total   panggilan   KB/panggilan   query");
  for (const [q, e] of [...byQuery].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 25)) {
    console.log(`${kb(e.bytes)}   ${String(e.calls).padStart(9)}   ${kb(e.bytes / e.calls)}   ${q.slice(0, 90)}`);
  }
});
