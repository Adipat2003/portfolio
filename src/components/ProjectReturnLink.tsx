"use client";

import { useEffect, useState } from "react";

export default function ProjectReturnLink({ slug }: { slug: string }) {
  const [href, setHref] = useState("/portfolio/");
  const [returnState, setReturnState] = useState<{ scrollY: number; rideChapter?: string; ridePhase?: number } | null>(null);

  useEffect(() => {
    try {
      const referrer = new URL(document.referrer);
      if (referrer.origin !== window.location.origin || referrer.pathname !== "/portfolio/") return;
      const key = `portfolio:return:${slug}`;
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw) as { href?: string; scrollY?: number; rideChapter?: string; ridePhase?: number; savedAt?: number };
      sessionStorage.removeItem(key);
      if (!saved.href || !Number.isFinite(saved.scrollY) || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt! > 10 * 60_000) return;
      const target = new URL(saved.href, window.location.origin);
      if (target.origin !== window.location.origin || target.pathname !== "/portfolio/") return;
      const scroll = Number(saved.scrollY);
      if (scroll < 0) return;
      setHref(`${target.pathname}${target.search}${target.hash}`);
      setReturnState({ scrollY: scroll, rideChapter: saved.rideChapter, ridePhase: saved.ridePhase });
    } catch {
      // Keep the Dispatch link as the direct-entry fallback.
    }
  }, [slug]);

  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (returnState !== null) {
          try {
            sessionStorage.setItem("portfolio:return-scroll", JSON.stringify(returnState));
            return;
          } catch {
            // Fall through to same-tab browser history when storage is unavailable.
          }
        }
        try {
          const referrer = new URL(document.referrer);
          if (referrer.origin === window.location.origin && referrer.pathname === "/portfolio/" && window.history.length > 1) {
            event.preventDefault();
            window.history.back();
          }
        } catch {
          // The ordinary portfolio link still works when storage is unavailable.
        }
      }}
    >
      &larr; Return to previous view
    </a>
  );
}
