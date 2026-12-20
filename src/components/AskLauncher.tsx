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
      const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]')];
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
      <button ref={trigger} type="button" className="ask-launcher" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setRequest(null); setOpen(true); }}>
        <span aria-hidden="true">✳</span> Ask the guide <kbd>?</kbd>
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
