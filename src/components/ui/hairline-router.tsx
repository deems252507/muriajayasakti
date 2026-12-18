"use client";

import type { ComponentProps, CSSProperties } from "react";
import { Router } from "@lucasmarkes/hairline/react";

/**
 * Router wifi dari @lucasmarkes/hairline: antenanya condong ke arah kursor/sentuhan.
 * Palet diset eksplisit untuk latar gelap layar status (aplikasi ini tidak memakai token shadcn).
 * `style` yang diberikan menimpa palet ini.
 */
const palette = {
  "--hairline-plate": "#0b1220",
  "--hairline-hi": "#ffffff",
  "--hairline-edge": "#94a3b8",
  "--hairline-mid": "#64748b",
  "--hairline-lo": "rgba(255,255,255,0.22)",
} as CSSProperties;

export default function HairlineRouter({ style, ...props }: ComponentProps<typeof Router>) {
  return <Router style={{ ...palette, ...style }} {...props} />;
}
