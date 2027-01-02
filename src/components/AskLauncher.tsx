"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { site } from "@/content/load";
import AskBox from "./AskBox";
import { ASK_REQUEST_EVENT } from "./AskPrompts";
import type { AskContext } from "@/content/ask-context";
import styles from "./AskLauncher.module.css";

export default function AskLauncher() {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [entered, setEntered] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [request, setRequest] = useState<{ id: number; question: string } | null>(null);
  const [requestContext, setRequestContext] = useState<AskContext | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const openingOrigin = useRef<{ x: number; y: number } | null>(null);
  const closeTimer = useRef<number | null>(null);
  const requestId = useRef(0);
  const pointer = useRef<{ id: number; startX: number; startY: number; left: number; top: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  const preferredPosition = useRef<{ left: number; top: number } | null>(null);
  const manuallyPositioned = useRef(false);
  const [position, setPosition] = useState<{ left: number; top: number; overlap: boolean } | null>(null);
  const focusable = (element: HTMLElement | null): element is HTMLElement => Boolean(element?.isConnected && element.getClientRects().length && getComputedStyle(element).visibility !== "hidden");
  const captureOrigin = () => {
    const dot = focusable(trigger.current) ? trigger.current : null;
    const terminalInput = document.querySelector<HTMLElement>(".terminal-overlay .ask-input");
    const origin = dot ?? (focusable(terminalInput) ? terminalInput : null);
    const bounds = origin?.getBoundingClientRect();
    openingOrigin.current = bounds ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 } : null;
  };
  const openDialog = (question?: string, context?: AskContext | null) => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    captureOrigin();
    setClosing(false);
    setEntered(false);
    if (question?.trim()) {
      requestId.current += 1;
      setRequest({ id: requestId.current, question: question.trim() });
    } else {
      setRequest(null);
    }
    setRequestContext(context ?? null);
    setOpen(true);
  };
  const finishClose = () => {
    setOpen(false);
    setClosing(false);
    setEntered(false);
    const target = returnFocus.current;
    returnFocus.current = null;
    const terminalInput = document.querySelector<HTMLElement>(".terminal-overlay .ask-input");
    if (target !== trigger.current && focusable(target)) target.focus();
    else if (focusable(terminalInput)) terminalInput.focus();
    else if (focusable(trigger.current)) trigger.current?.focus();
  };
  const updatePosition = (next: { left: number; top: number; overlap: boolean }) => {
    setPosition((current) => current && current.left === next.left && current.top === next.top && current.overlap === next.overlap ? current : next);
  };
  const closeDialog = () => {
    if (!open || closeTimer.current !== null) return;
    setClosing(true);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      finishClose();
    }, duration);
  };

  const place = (left: number, top: number, manual = false) => {
    const button = trigger.current;
    if (!button) return;
    const margin = 12;
    const clamp = (value: number, max: number) => Math.max(margin, Math.min(max - button.offsetWidth - margin, value));
    let x = clamp(left, window.innerWidth);
    let y = Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, top));
		const blockers = [...document.querySelectorAll<HTMLElement>(".concept-bar,.atlas-conditions,.guide-conditions,.trip-strip,.station-panel,.willis-details,.terminal-card,.explore-dock,.explore-context-help,.explore-drawer,.explore-drawer-head button,.ask-box,.filter-bar-top,.dispatch-experience article h3 a,.dispatch-featured h3 a,.project-card h3 a,.project-story-visual [role=region],.project-demo-section button,.project-demo-section input,.project-demo-section select,.detail-head h1,.detail-head .headerActions a,.detail-head .pageIndex a,.detail-head .back a,.detail-head .profileLinks a,.hero h1,.hero-meta,.atlas-hero-copy h1,.atlas-hero-copy .lede,footer.site-foot")];
    const safeArea = [...document.querySelectorAll<HTMLElement>("[data-ask-launcher-safe-area]")]
      .find((candidate) => candidate.getClientRects().length && getComputedStyle(candidate).visibility !== "hidden");
    const safeBounds = safeArea?.getBoundingClientRect();
    const drawer = safeArea?.closest<HTMLElement>(".explore-drawer");
    const drawerVisible = Boolean(drawer?.getClientRects().length && getComputedStyle(drawer).visibility !== "hidden" && safeBounds?.width && safeBounds?.height);
    const anchorPosition = drawerVisible && safeBounds
      ? { left: safeBounds.left + (safeBounds.width - button.offsetWidth) / 2, top: safeBounds.top + (safeBounds.height - button.offsetHeight) / 2 }
      : null;
    if (manual) {
      manuallyPositioned.current = true;
      preferredPosition.current = { left: x, top: y };
      const overlapsControls = blockers.some((blocker) => {
        if (drawerVisible && blocker === drawer) return false;
        const box = blocker.getBoundingClientRect();
        return x < box.right && x + button.offsetWidth > box.left && y < box.bottom && y + button.offsetHeight > box.top;
      });
      const overlapsDrawer = Boolean(drawerVisible && drawer && x < drawer.getBoundingClientRect().right && x + button.offsetWidth > drawer.getBoundingClientRect().left && y < drawer.getBoundingClientRect().bottom && y + button.offsetHeight > drawer.getBoundingClientRect().top);
      if (anchorPosition && (overlapsControls || overlapsDrawer)) {
        x = clamp(anchorPosition.left, window.innerWidth);
        y = Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, anchorPosition.top));
      }
      const overlap = blockers.some((blocker) => {
        if (drawerVisible && blocker === drawer && anchorPosition) return false;
        const box = blocker.getBoundingClientRect();
        return x < box.right && x + button.offsetWidth > box.left && y < box.bottom && y + button.offsetHeight > box.top;
      });
      updatePosition({ left: x, top: y, overlap });
      try { localStorage.setItem("guide-dot-position-v1", JSON.stringify({ left: x / window.innerWidth, top: y / window.innerHeight })); } catch { /* Private browsing still gets a movable guide. */ }
      return;
    }
    if (anchorPosition) {
      x = clamp(anchorPosition.left, window.innerWidth);
      y = Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, anchorPosition.top));
      updatePosition({ left: x, top: y, overlap: false });
      return;
    }
    const boxes = blockers.map((blocker) => blocker.getBoundingClientRect());
    const overlaps = (candidateX: number, candidateY: number, box: DOMRect) => candidateX < box.right + 8 && candidateX + button.offsetWidth > box.left - 8 &&
      candidateY < box.bottom + 8 && candidateY + button.offsetHeight > box.top - 8;
    const crowded = boxes.some((box) => overlaps(x, y, box));
    if (crowded) {
      const xs = new Set([x, margin, window.innerWidth - button.offsetWidth - margin]);
      const ys = new Set([y, margin, window.innerHeight - button.offsetHeight - margin]);
      for (const box of boxes) {
        xs.add(clamp(box.left - button.offsetWidth - 8, window.innerWidth));
        xs.add(clamp(box.right + 8, window.innerWidth));
        ys.add(Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, box.top - button.offsetHeight - 8)));
        ys.add(Math.max(margin, Math.min(window.innerHeight - button.offsetHeight - margin, box.bottom + 8)));
      }
      const candidates = [...xs].flatMap((candidateX) => [...ys].map((candidateY) => [candidateX, candidateY] as const))
        .filter(([candidateX, candidateY]) => boxes.every((box) => !overlaps(candidateX, candidateY, box)));
      candidates.sort((a, b) => Math.hypot(a[0] - left, a[1] - top) - Math.hypot(b[0] - left, b[1] - top));
      if (candidates.length) [x, y] = candidates[0];
    }
    const overlap = boxes.some((box) => overlaps(x, y, box));
    updatePosition({ left: x, top: y, overlap });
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
    let observerFrame = 0;
    const isAtlasMutation = (node: Node) => {
      if (!(node instanceof Element)) return false;
      return node.matches("#view-atlas,.willis-riverfront,.explore-drawer,.terminal-card,[data-ask-launcher-safe-area]") ||
        Boolean(node.closest("#view-atlas,.willis-riverfront")) ||
        Boolean(node.querySelector("#view-atlas,.willis-riverfront,.explore-drawer,.terminal-card,[data-ask-launcher-safe-area]"));
    };
    const observer = new MutationObserver((records) => {
      if (!records.some((record) => isAtlasMutation(record.target) || [...record.addedNodes].some(isAtlasMutation))) return;
      const terminal = document.querySelector<HTMLElement>(".terminal-overlay");
      const activeTerminal = Boolean(terminal?.getClientRects().length && getComputedStyle(terminal).visibility !== "hidden");
      setTerminalOpen((current) => current === activeTerminal ? current : activeTerminal);
      if (observerFrame) return;
      observerFrame = requestAnimationFrame(() => {
        observerFrame = 0;
        const bounds = trigger.current?.getBoundingClientRect();
        const preferred = preferredPosition.current ?? bounds;
        if (preferred) place(preferred.left, preferred.top, manuallyPositioned.current);
      });
    });
    const terminal = document.querySelector<HTMLElement>(".terminal-overlay");
    setTerminalOpen(Boolean(terminal?.getClientRects().length && getComputedStyle(terminal).visibility !== "hidden"));
    if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ["class", "hidden", "data-active", "data-mode", "aria-expanded", "open"], childList: true, subtree: true });
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", reposition);
      if (frame) cancelAnimationFrame(frame);
      if (observerFrame) cancelAnimationFrame(observerFrame);
      observer.disconnect();
    };
  }, [position]);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ question?: string; context?: AskContext }>).detail;
      if (detail !== undefined && detail !== null && typeof detail !== "object") return;
      const question = typeof detail?.question === "string" ? detail.question : undefined;
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : trigger.current;
      openDialog(question, detail?.context ?? null);
    };
    window.addEventListener(ASK_REQUEST_EVENT, onRequest);
    return () => window.removeEventListener(ASK_REQUEST_EVENT, onRequest);
  }, []);

  useLayoutEffect(() => {
    if (!open || !dialog.current) return;
    const node = dialog.current;
    const parent = node.offsetParent;
    const parentBounds = parent instanceof HTMLElement ? parent.getBoundingClientRect() : { left: 0, top: 0 };
    const layoutLeft = parentBounds.left + (parent instanceof HTMLElement ? parent.clientLeft : 0) + node.offsetLeft;
    const layoutTop = parentBounds.top + (parent instanceof HTMLElement ? parent.clientTop : 0) + node.offsetTop;
    const origin = openingOrigin.current;
    node.style.setProperty("--ask-origin-x", `${origin ? origin.x - layoutLeft : node.offsetWidth / 2}px`);
    node.style.setProperty("--ask-origin-y", `${origin ? origin.y - layoutTop : node.offsetHeight / 2}px`);
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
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
        closeDialog();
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
        const terminalInput = document.querySelector<HTMLElement>(".terminal-overlay .ask-input");
        if (focusable(terminalInput)) {
          terminalInput.focus();
          return;
        }
        returnFocus.current = trigger.current;
        openDialog();
      }
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);

  return (
    <>
      <noscript>
        <style>{`.ask-launcher{display:none!important}`}</style>
      </noscript>
      <button ref={trigger} type="button" className={`ask-launcher ${styles.launcher}`} aria-label="Ask AI. Press question mark to open. Drag to move with pointer or arrow keys." title="Ask AI. Drag to move." aria-haspopup="dialog" aria-expanded={open} hidden={terminalOpen}
        style={position ? { left: position.left, top: position.top, right: "auto", bottom: "auto" } : undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onKeyDown={onMoveKey}
        data-overlap={position?.overlap ? "true" : "false"}
        onClick={() => { if (moved.current) { moved.current = false; return; } returnFocus.current = trigger.current; openDialog(); }}>
        <span className={styles.icon} aria-hidden="true">✳</span><span className={styles.label}>Ask AI</span>
      </button>
      {open ? (
        <div className={`ask-dialog-backdrop ${styles.backdrop}`} data-closing={closing ? "true" : undefined} onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
          <div ref={dialog} className={`ask-dialog ${styles.dialog}`} data-entered={entered ? "true" : "false"} data-closing={closing ? "true" : undefined} role="dialog" aria-modal="true" aria-labelledby="global-ask-heading">
            <button type="button" className="ask-dialog-close" aria-label="Close guide" onClick={closeDialog}>×</button>
            <AskBox examples={site.ask_examples} headingId="global-ask-heading" heading="Ask about Aditya's work" variant="panel" initialQuestion={request} context={requestContext} />
          </div>
        </div>
      ) : null}
    </>
  );
}
