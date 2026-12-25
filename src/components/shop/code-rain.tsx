import { useEffect, useRef, useState } from "react";

/** Kodingan hiasan (tidak dijalankan) yang bergulir di atas foto. */
const CODE = `override: function(sys, n) {
  var r, i = 0, len = sys.length;
  if (n) {
    for (; i < len; i++) {
      r = kernel.inject(sys[i], n);
      if (r === false) break;
    }
  }
  return sys;
},
decrypt: function(key, data) {
  return data.map(b => b ^ key.charCodeAt(0));
},
while (access !== "GRANTED") {
  port = scan(0x1F90); trace.bypass(port);
}
firewall: { status: "DOWN", retry: 0 },
root@server:~# ./shutdown --force --all`;

const LOG = ["connecting 192.168.0.13 ...", "bypass firewall ........ OK", "crack password ......... OK", "inject payload ......... OK", "download database ...... ", "lock all terminals ..... OK", ">> SYSTEM HIJACKED <<"];

/** Hiasan saja: hujan karakter, kodingan bergulir, log peretasan, dan banner. Tidak menjalankan apa pun. */
export function CodeRain() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [line, setLine] = useState(LOG.length);
  const [percent, setPercent] = useState(100);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setPercent((n) => (n >= 100 ? 0 : n + 1)), 70);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let drops: number[] = [];
    const resize = () => {
      el.width = window.innerWidth;
      el.height = window.innerHeight;
      drops = Array.from({ length: Math.ceil(el.width / 16) }, () => Math.floor(Math.random() * -40));
    };
    resize();
    window.addEventListener("resize", resize);
    const rain = window.setInterval(() => {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
      ctx.fillRect(0, 0, el.width, el.height);
      ctx.globalCompositeOperation = "source-over";
      ctx.font = "bold 15px monospace";
      drops.forEach((y, x) => {
        ctx.fillStyle = Math.random() > 0.95 ? "#e8ffe8" : "#00ff66";
        ctx.fillText(String.fromCharCode(33 + Math.floor(Math.random() * 90)), x * 16, y * 16);
        drops[x] = y * 16 > el.height && Math.random() > 0.96 ? 0 : y + 1;
      });
    }, 55);
    setLine(0);
    const log = window.setInterval(() => setLine((n) => (n + 1) % (LOG.length + 4)), 600);
    return () => { window.clearInterval(rain); window.clearInterval(log); window.removeEventListener("resize", resize); };
  }, []);
  return (
    <div aria-hidden="true" className="ab-code">
      <pre>{`${CODE}\n${CODE}\n${CODE}\n${CODE}\n`}</pre>
      <canvas ref={canvas} />
      <div className="ab-log">{LOG.slice(0, line).map((t) => <div key={t}>{t}{t.startsWith("download") ? `${percent}%` : ""}</div>)}<span>_</span></div>
      <div className="ab-denied">⚠ ACCESS DENIED ⚠</div>
    </div>
  );
}
