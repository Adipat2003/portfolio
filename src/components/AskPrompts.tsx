"use client";

import type { AskContext } from "@/content/ask-context";
type AskExample = { question: string };

export const ASK_REQUEST_EVENT = "portfolio:ask";

/** Send a preset question to the one shared guide dialog. */
export function askWithSharedGuide(question?: string, context?: AskContext) {
  window.dispatchEvent(new CustomEvent(ASK_REQUEST_EVENT, { detail: { question, context } }));
}

export default function AskPrompts({ examples }: { examples: AskExample[] }) {
  return (
    <div className="ask-row" role="group" aria-label="Example questions">
      {examples.map((example) => (
        <button key={example.question} type="button" className="chip" onClick={() => askWithSharedGuide(example.question)}>
          {example.question}
        </button>
      ))}
    </div>
  );
}
