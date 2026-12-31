import type { Metadata } from "next";
import "./fonts.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { seasons, site } from "@/content/load";
import { riverDyeActive } from "@/content/season";
import SeasonSync from "@/components/SeasonSync";

export const metadata: Metadata = {
  metadataBase: new URL("https://adipat2003.github.io/portfolio/"),
  title: "Aditya Patel: Engineering Portfolio",
  description: `${site.tagline} ${site.intro}`,
  alternates: { canonical: "/" },
  icons: { icon: [{ url: "/portfolio/favicon.svg", type: "image/svg+xml" }] },
  openGraph: {
    type: "website",
    url: "/",
    title: "Aditya Patel: Engineering Portfolio",
    description: `${site.tagline} ${site.intro}`,
    siteName: "Aditya Patel",
  },
  twitter: {
    card: "summary",
    title: "Aditya Patel: Engineering Portfolio",
    description: `${site.tagline} ${site.intro}`,
  },
};

/**
 * Resolved once at build time and baked into the exported HTML, so the first
 * paint carries the right season with no client work. SeasonSync corrects it
 * after hydration when a boundary has passed since the build.
 */
const season = seasons.seasonFor(new Date());
const palette = seasons.paletteFor(season);
const seasonStyle = {
  "--accent": palette.accent,
  "--accent-soft": palette.accent_soft,
  "--atlas-sky-1": palette.sky[0],
  "--atlas-sky-2": palette.sky[1],
  "--atlas-sky-3": palette.sky[2],
  "--atlas-lights": palette.lights,
} as React.CSSProperties;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-season={season}
      data-river-dye={riverDyeActive(new Date()) ? "true" : "false"}
      style={seasonStyle}
    >
      <head>
        <noscript><style>{`.seg{display:none!important}#view-dispatch .hero-action-atlas{display:none!important}`}</style></noscript>
        <link rel="preload" href="/portfolio/fonts/inter/latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/portfolio/fonts/fraunces/latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/portfolio/fonts/jetbrains-mono/latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="alternate" type="application/json" href="/portfolio/api/portfolio.json" />
      </head>
      <body>
        <SeasonSync />
        {children}
      </body>
    </html>
  );
}
