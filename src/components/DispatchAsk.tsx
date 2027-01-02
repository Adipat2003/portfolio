"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import AskPrompts, { askWithSharedGuide } from "./AskPrompts";

type AskExample = { question: string };

export default function DispatchAsk({ examples }: { examples: AskExample[] }) {
	const inputId = useId();
	const [ready, setReady] = useState(false);
	const [question, setQuestion] = useState("");
	const input = useRef<HTMLInputElement>(null);

	useEffect(() => setReady(true), []);

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const trimmed = question.trim();
		if (!trimmed) return;
		input.current?.focus({ preventScroll: true });
		askWithSharedGuide(trimmed);
		setQuestion("");
	}

	return (
		<div className="ask-box dispatch-ask-box">
			<p>Write a question or pick a prompt. Ask AI opens in the shared guide dot.</p>
			{ready ? <>
				<form className="ask-row" onSubmit={submit}>
					<label className="sr-only" htmlFor={inputId}>Ask AI about Aditya’s work</label>
					<input
						ref={input}
						id={inputId}
						className="ask-input"
						type="text"
						value={question}
						onChange={(event) => setQuestion(event.currentTarget.value)}
						placeholder="Ask about a project, decision, or result"
						autoComplete="off"
					/>
					<button className="chip ask-submit" type="submit" disabled={!question.trim()}>Ask AI</button>
				</form>
				<AskPrompts examples={examples} />
			</> : <p>Enable JavaScript to open Ask AI from this section.</p>}
		</div>
	);
}
