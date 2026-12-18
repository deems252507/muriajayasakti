/**
 * Logo "ERROR" beranimasi (segitiga peringatan merah + tulisan ERROR).
 * Dibuat sebagai SVG supaya tajam di semua layar dan latarnya transparan (menyatu dengan layar gelap).
 * Animasi (lihat styles.css, awalan `err-`): segitiga tergambar, logo muncul membal, tulisan sempat bergetar,
 * lalu cahaya merah berdenyut terus dan sesekali ada kedipan glitch. Mati otomatis kalau perangkat memilih "kurangi gerakan".
 */
export function ErrorSign({ label = "Terjadi kesalahan", className = "" }: { label?: string; className?: string }) {
  return (
    <svg
      className={`err-sign ${className}`.trim()}
      viewBox="0 0 160 148"
      role="img"
      aria-label={label}
      style={{ overflow: "visible" }}
    >
      <defs>
        <radialGradient id="err-glow-grad" cx="50%" cy="52%" r="50%">
          <stop offset="0%" stopColor="#ff1f1f" stopOpacity="0.75" />
          <stop offset="55%" stopColor="#c40000" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#7a0000" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Cahaya latar yang berdenyut */}
      <ellipse className="err-glow" cx="80" cy="74" rx="92" ry="80" fill="url(#err-glow-grad)" />

      <g className="err-pop">
        {/* Segitiga luar: tergambar pelan-pelan, lalu menyala berdenyut */}
        <g className="err-tri-wrap">
          <path
            className="err-tri-fill"
            d="M80 26 L125 107 L35 107 Z"
            fill="rgba(255,30,30,0.10)"
            stroke="none"
          />
          <path
            className="err-tri"
            d="M80 26 L125 107 L35 107 Z"
            pathLength={1}
            fill="none"
            stroke="#ff2b2b"
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          {/* Segitiga dalam, tipis */}
          <path
            className="err-tri-in"
            d="M80 41 L111 98 L49 98 Z"
            pathLength={1}
            fill="none"
            stroke="#ff4a4a"
            strokeOpacity="0.55"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </g>

        {/* Tanda seru: batang tembus di belakang tulisan */}
        <rect className="err-bang" x="78.2" y="50" width="3.6" height="47" rx="1.2" fill="#ff3b3b" />

        {/* Garis kecil di kiri dan kanan tulisan */}
        <rect className="err-tick err-tick-l" x="13" y="71" width="3.4" height="15" rx="1" fill="#ff3434" />
        <rect className="err-tick err-tick-r" x="143.6" y="71" width="3.4" height="15" rx="1" fill="#ff3434" />

        {/* Bayangan glitch merah & biru muda di belakang tulisan */}
        <text className="err-text err-text-r" x="80" y="88" textAnchor="middle" fill="#ff2b2b">
          ERROR
        </text>
        <text className="err-text err-text-c" x="80" y="88" textAnchor="middle" fill="#27e0ff">
          ERROR
        </text>
        <text className="err-text err-text-main" x="80" y="88" textAnchor="middle" fill="#fff">
          ERROR
        </text>
      </g>
    </svg>
  );
}
