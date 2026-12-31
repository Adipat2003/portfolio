"use client";

import { useEffect, useRef, useState } from "react";
import { site } from "@/content/load";
import AskBox from "./AskBox";
import { ASK_REQUEST_EVENT } from "./AskPrompts";

export default function AskLauncher() {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<{ id: number; question: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);
  const pointer = useRef<{ id: number; startX: number; startY: number; left: number; top: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  const preferredPosition = useRef<{ left: number; top: number } | null>(null);
  const manuallyPositioned = useRef(false);
  const [position, setPosition] = useState<{ left: number; top: number; overlap: boolean } | null>(null);

  const place = (left: number, top: number, manual = false) => {
    const button = trigger.current;
    if (!button) return;
    const margin = 12;
    const clamp = (value: number, max: number) => Math.max(margin, Math.min(max - button.offsetWidth - margin, value));
    let x = clamp(left, window.innerWidth);
    let y = Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, top));
    const blockers = [...document.querySelectorAll<HTMLElement>(".concept-bar,.atlas-conditions,.trip-strip,.willis-details,.explore-dock,.explore-drawer,.ask-box,.filter-bar-top,.dispatch-experience article,.project-card,.hero h1,.hero-meta,.atlas-hero-copy h1,.atlas-hero-copy .lede,footer.site-foot")];
    if (manual) {
      manuallyPositioned.current = true;
      preferredPosition.current = { left: x, top: y };
      const overlap = blockers.some((blocker) => {
        const box = blocker.getBoundingClientRect();
        return x < box.right && x + button.offsetWidth > box.left && y < box.bottom && y + button.offsetHeight > box.top;
      });
      setPosition({ left: x, top: y, overlap });
      try { localStorage.setItem("guide-dot-position-v1", JSON.stringify({ left: x / window.innerWidth, top: y / window.innerHeight })); } catch { /* Private browsing still gets a movable guide. */ }
      return;
    }
    const drawerHead = document.querySelector<HTMLElement>(".explore-drawer .explore-drawer-head");
    const drawerTitle = drawerHead?.querySelector<HTMLElement>("h2") ?? drawerHead?.querySelector<HTMLElement>("p");
    const drawerClose = drawerHead?.querySelector<HTMLElement>("button");
    if (drawerHead && drawerTitle && drawerClose) {
      const titleBox = drawerTitle.getBoundingClientRect();
      const closeBox = drawerClose.getBoundingClientRect();
      const gap = closeBox.left - titleBox.right;
      const overlapsClose = x < closeBox.right && x + button.offsetWidth > closeBox.left && y < closeBox.bottom && y + button.offsetHeight > closeBox.top;
      if (overlapsClose && gap >= button.offsetWidth + 8) {
        const headBox = drawerHead.getBoundingClientRect();
        const x = titleBox.right + (gap - button.offsetWidth) / 2;
        const y = headBox.top + (headBox.height - button.offsetHeight) / 2;
        setPosition({ left: x, top: y, overlap: false });
        return;
      }
    }
    for (const blocker of blockers) {
      const box = blocker.getBoundingClientRect();
      const overlaps = (candidateX: number, candidateY: number) => candidateX < box.right + 8 && candidateX + button.offsetWidth > box.left - 8 &&
        candidateY < box.bottom + 8 && candidateY + button.offsetHeight > box.top - 8;
      if (!overlaps(x, y)) continue;
      const candidates = [
        [x, box.top - button.offsetHeight - 8], [x, box.bottom + 8],
        [box.left - button.offsetWidth - 8, y], [box.right + 8, y],
      ].map(([candidateX, candidateY]) => [clamp(candidateX, window.innerWidth), Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, candidateY))] as const)
        .filter(([candidateX, candidateY]) => !overlaps(candidateX, candidateY));
      if (candidates.length) {
        candidates.sort((a, b) => Math.hypot(a[0] - left, a[1] - top) - Math.hypot(b[0] - left, b[1] - top));
        [x, y] = candidates[0];
      }
    }
    const overlap = blockers.some((blocker) => {
      const box = blocker.getBoundingClientRect();
      return x < box.right && x + button.offsetWidth > box.left && y < box.bottom && y + button.offsetHeight > box.top;
    });
    if (overlap) x = Math.max(0, window.innerWidth - button.offsetWidth);
    setPosition({ left: x, top: y, overlap });
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem("guide-dot-position-v1");
      if (!raw) {
        preferredPosition.current = { left: window.innerWidth - 60, top: 200 };
        place(preferredPosition.current.left, preferredPosition.current.top);
      } else {
        const saved = JSON.parse(raw) as { left?: number; top?: number };
        if (typeof saved.left === "number" && Number.isFinite(saved.left) && typeof saved.top === "number" && Number.isFinite(saved.top)) {
          preferredPosition.current = { left: saved.left * window.innerWidth, top: saved.top * window.innerHeight };
          place(preferredPosition.current.left, preferredPosition.current.top);
        } else {
          preferredPosition.current = { left: window.innerWidth - 60, top: 200 };
          place(preferredPosition.current.left, preferredPosition.current.top);
        }
      }
    } catch { /* Ignore malformed or unavailable local storage. */ }
    const settle = window.setTimeout(() => {
      const bounds = trigger.current?.getBoundingClientRect();
      const preferred = preferredPosition.current ?? bounds;
      if (preferred) place(preferred.left, preferred.top);
    }, 260);
    return () => window.clearTimeout(settle);
  }, []);

  useEffect(() => {
    let frame = 0;
    const reposition = () => {
      if (!position || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const preferred = preferredPosition.current ?? position;
        place(preferred.left, preferred.top, manuallyPositioned.current);
      });
    };
    const onResize = () => {
      reposition();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", reposition, { passive: true });
    const atlas = document.getElementById("view-atlas");
    const observer = atlas ? new MutationObserver(() => {
      const bounds = trigger.current?.getBoundingClientRect();
      const preferred = preferredPosition.current ?? bounds;
      if (preferred) place(preferred.left, preferred.top, manuallyPositioned.current);
    }) : null;
    if (atlas) observer?.observe(atlas, { attributes: true, attributeFilter: ["data-active"], childList: true, subtree: true });
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", reposition);
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [position]);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const question = (event as CustomEvent<{ question?: string }>).detail?.question?.trim();
      if (!question) return;
      requestId.current += 1;
      setRequest({ id: requestId.current, question });
      setOpen(true);
    };
    window.addEventListener(ASK_REQUEST_EVENT, onRequest);
    return () => window.removeEventListener(ASK_REQUEST_EVENT, onRequest);
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    pointer.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, left: box.left, top: box.top, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    drag.moved = true;
    place(drag.left + dx, drag.top + dy, true);
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!pointer.current || pointer.current.id !== event.pointerId) return;
    moved.current = pointer.current.moved;
    pointer.current = null;
  };
  const onMoveKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const delta = event.shiftKey ? 48 : 16;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    place(box.left + (event.key === "ArrowRight" ? delta : event.key === "ArrowLeft" ? -delta : 0), box.top + (event.key === "ArrowDown" ? delta : event.key === "ArrowUp" ? -delta : 0), true);
  };

  useEffect(() => {
    if (!open) return;
    dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setRequest(null);
        trigger.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
        .filter((item) => item.tabIndex >= 0 && !(item.tagName !== "SUMMARY" && item.closest("details:not([open])")) && !item.closest('[aria-hidden="true"]') && item.getClientRects().length > 0 && getComputedStyle(item).visibility !== "hidden");
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.key === "?" && !event.metaKey && !event.ctrlKey && !event.altKey &&
        !(target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))) {
        event.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);

  return (
    <>
      <button ref={trigger} type="button" className="ask-launcher" aria-label="Ask the guide about this portfolio. Drag to move, or use arrow keys. Press question mark to open." title="Ask the guide (drag to move)" aria-haspopup="dialog" aria-expanded={open}
        style={position ? { left: position.left, top: position.top, right: "auto", bottom: "auto" } : undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onKeyDown={onMoveKey}
        data-overlap={position?.overlap ? "true" : "false"}
        onClick={() => { if (moved.current) { moved.current = false; return; } setRequest(null); setOpen(true); }}>
        <span aria-hidden="true">✳</span><span className="ask-launcher-label">Ask the guide</span><kbd aria-hidden="true">?</kbd>
      </button>
      {open ? (
        <div className="ask-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setOpen(false); setRequest(null); trigger.current?.focus(); } }}>
          <div ref={dialog} className="ask-dialog" role="dialog" aria-modal="true" aria-labelledby="global-ask-heading">
            <button type="button" className="ask-dialog-close" aria-label="Close guide" onClick={() => { setOpen(false); setRequest(null); trigger.current?.focus(); }}>×</button>
            <AskBox examples={site.ask_examples} headingId="global-ask-heading" heading="Ask about Aditya's work" variant="panel" initialQuestion={request} />
          </div>
        </div>
      ) : null}
    </>
  );
}
