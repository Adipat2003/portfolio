"use client";

import { useEffect, useRef, useState } from "react";
import { ctaNetwork, publishedProjects, site } from "@/content/load";
import { buildRetriever, NO_ANSWER, type Match } from "@/content/retrieval";
import type { Figure } from "@/content/schema";

type AskExample = { question: string; answer: string; source: string };

/**
 * The hosted service base URL, baked at build time. Empty on the static
 * Pages build, so the ask feature runs on local grounded retrieval; set it
 * (NEXT_PUBLIC_SERVICE_URL) and the same UI upgrades to model-polished
 * answers from the service, falling back locally on any failure.
 */
const SERVICE_URL = process.env.NEXT_PUBLIC_SERVICE_URL ?? "";

// The retriever indexes exactly what the page renders, so an answer can never
// come from a record the reader is not looking at.
const { retrieve } = buildRetriever({ site, projects: publishedProjects, transit: ctaNetwork });

/** A figure keeps its own hedging, so it is shown exactly as the record has it. */
function FigureLine({ figure }: { figure: Figure }) {
  return (
    <li className="fig">
      <b>{figure.value}</b> {figure.label} <i>({figure.kind})</i>
    </li>
  );
}

/** The record behind a match, rendered so every claim carries its source. */
function MatchBody({ match, compact = false }: { match: Match; compact?: boolean }) {
  if (match.kind === "project") {
    const p = match.project;
    return (
      <div className="ask-result">
        <h3>{p.title}</h3>
        <p>{p.summary}</p>
        {!compact && p.role ? (
          <p className="role">
            <b>Role:</b> {p.role}
          </p>
        ) : null}
        {!compact && p.outcome ? <p>{p.outcome}</p> : null}
        {!compact && p.approach.length ? (
          <ul className="steps">
            {p.approach.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        ) : null}
        {!compact && p.figures.length ? (
          <ul className="figs">
            {p.figures.map((f, i) => (
              <FigureLine key={`${f.value}-${i}`} figure={f} />
            ))}
          </ul>
        ) : null}
        <p className="link">
          <a href={`/portfolio/projects/${p.slug}/`}>Read the {p.title} project details</a>
        </p>
      </div>
    );
  }
  if (match.kind === "figure") {
    return (
      <div className="ask-result">
        <h3>{match.figure.label}</h3>
        <ul className="figs">
          <FigureLine figure={match.figure} />
        </ul>
      </div>
    );
  }
  if (match.kind === "example") {
    return (
      <div className="ask-result">
        <p>{match.example.answer}</p>
      </div>
    );
  }
  return (
    <div className="ask-result">
      {!(compact && match.title === "CTA current service information") ? <h3>{match.title}</h3> : null}
      {compact && match.title === "CTA current service information" ? (
        <p>Static CTA line and station data only. No live arrivals, service alerts, schedules, or fare information. Check the <a href="https://www.transitchicago.com/tracker/" target="_blank" rel="noreferrer">CTA Train Tracker</a>, <a href="https://www.transitchicago.com/schedules/" target="_blank" rel="noreferrer">CTA schedules</a>, or <a href="https://www.transitchicago.com/fares/" target="_blank" rel="noreferrer">CTA fares</a>.</p>
      ) : <p>{linkedText(match.body, compact)}</p>}
    </div>
  );
}

/** Where a match came from, shown under every answer. */
function matchSource(match: Match): string {
  if (match.kind === "project") return `Project record: ${match.project.slug}`;
  if (match.kind === "figure") return `Impact figure: ${match.figure.source}`;
  if (match.kind === "example") return match.example.source;
  return match.source;
}

type VerifiedReference = { href: string; label: string };

/** Build answer links only from project and section records already in the site corpus. */
function verifiedReferences(matches: Match[]): VerifiedReference[] {
  const references = new Map<string, VerifiedReference>();
  const primaryProject = matches.find((match) => match.kind === "project");
  const addProject = (slug: string) => {
    const project = publishedProjects.find((candidate) => candidate.slug === slug);
    if (project) references.set(project.slug, {
      href: `/portfolio/projects/${project.slug}/`,
      label: `Project record: ${project.title}`,
    });
  };

  if (primaryProject?.kind === "project") addProject(primaryProject.project.slug);
  for (const match of matches) {
    if (match.kind === "figure") {
      const project = publishedProjects.find((candidate) => candidate.figures.some((figure) =>
        figure.label === match.figure.label && figure.value === match.figure.value && figure.source === match.figure.source));
      if (project) addProject(project.slug);
    } else if (match.kind === "example") {
      if (primaryProject?.kind === "project") addProject(primaryProject.project.slug);
    } else if (match.kind === "fact") {
      const experience = site.experience.find((entry) => entry.employer === match.title);
      if (experience) {
        references.set(`experience:${experience.employer}`, {
          href: "/portfolio/#f1-experience",
          label: `Experience record: ${experience.employer}`,
        });
        experience.case_studies?.forEach(addProject);
      } else if (match.title === "Who Aditya is") {
        references.set("section:about", { href: "/portfolio/#f1-about", label: "Portfolio backstory" });
      } else if (match.title === "Education") {
        references.set("section:education", { href: "/portfolio/#f1-education", label: "Education record" });
      } else if (match.title === "Skills") {
        references.set("section:skills", { href: "/portfolio/#f1-skills", label: "Skills record" });
      }
    }
  }
  return [...references.values()].slice(0, 3);
}

const ANSWER_LINK = /(https:\/\/[^\s]+|\/portfolio\/[A-Za-z0-9._~/-]+)/g;
const SAFE_PORTFOLIO_PATH = /^\/portfolio\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._~/-]+$/;

function linkedText(text: string, compact = false) {
  return text.split(ANSWER_LINK).map((part, index) => {
    const href = part.replace(/[.,;:!?]+$/, "");
    const external = /^https:\/\//.test(part);
    const internal = SAFE_PORTFOLIO_PATH.test(href);
    if (!external && !internal) return part;
    const label = compact && href.includes("/tracker/") ? "CTA Train Tracker" :
      compact && href.includes("/schedules/") ? "CTA schedules" :
      compact && href.includes("/fares/") ? "CTA fares" : href;
    return <a key={`${href}-${index}`} href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined}>{label}</a>;
  });
}

export default function AskBox({
  examples,
  headingId,
  heading,
  variant = "section",
  initialQuestion,
}: {
  examples: AskExample[];
  headingId: string;
  heading: string;
  variant?: "section" | "panel";
  initialQuestion?: { id: number; question: string } | null;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Match[] | null>(null);
  const [polished, setPolished] = useState<{ answer: string; sources: string[]; references: VerifiedReference[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const askedRequest = useRef<number | null>(null);
  const requestVersion = useRef(0);
  const requestController = useRef<AbortController | null>(null);
  const graceTimer = useRef<number | null>(null);
  const lifecycle = useRef(0);
  const examplesRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const version = ++lifecycle.current;
    return () => {
      queueMicrotask(() => {
        if (lifecycle.current !== version) return;
        requestVersion.current += 1;
        requestController.current?.abort();
        requestController.current = null;
        if (graceTimer.current !== null) window.clearTimeout(graceTimer.current);
        graceTimer.current = null;
      });
    };
  }, []);

  function ask(question: string) {
    const version = ++requestVersion.current;
    requestController.current?.abort();
    requestController.current = null;
    if (graceTimer.current !== null) window.clearTimeout(graceTimer.current);
    graceTimer.current = null;
    setQuery(question);
    if (variant === "panel" && examplesRef.current) examplesRef.current.open = false;
    setPolished(null);
    setResults(null);
    setPolishing(false);
    if (SERVICE_URL) {
      // The visitor never waits on the model. The grounded retrieval
      // answer renders after a short grace period (a warm model usually
      // answers within it), and the polished rephrase swaps in whenever
      // the hosted service lands. A cold service is never a dead screen.
      const controller = new AbortController();
      requestController.current = controller;
      const isCurrent = () => version === requestVersion.current && requestController.current === controller && !controller.signal.aborted;
      setPending(true);
      let settled = false;
      const local = retrieve(question);
      graceTimer.current = window.setTimeout(() => {
        if (!settled && isCurrent()) {
          setResults(local);
          setPending(false);
          setPolishing(true);
        }
      }, 1800);
      fetch(`${SERVICE_URL}/ask-model`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`service ${res.status}`);
          const data = await res.json();
          if (data?.grounded !== true || typeof data.answer !== "string" || !data.answer.trim()) throw new Error("not grounded");
          if (!isCurrent()) return;
          settled = true;
          if (graceTimer.current !== null) window.clearTimeout(graceTimer.current);
          graceTimer.current = null;
          if (data.model_polish !== true) {
            setResults(local);
          } else {
            const sources = Array.isArray(data.sources)
              ? data.sources.filter((source: unknown): source is string => typeof source === "string" && Boolean(source.trim())).slice(0, 6).map((source: string) => source.trim().slice(0, 180))
              : [];
            setPolished({ answer: data.answer.trim(), sources, references: verifiedReferences(local) });
          }
        })
        .catch(() => {
          if (!isCurrent()) return;
          settled = true;
          if (graceTimer.current !== null) window.clearTimeout(graceTimer.current);
          graceTimer.current = null;
          setResults(local);
        })
        .finally(() => {
          if (!isCurrent()) return;
          setPending(false);
          setPolishing(false);
          requestController.current = null;
        });
      return;
    }
    setResults(retrieve(question));
  }

  useEffect(() => {
    if (!initialQuestion || askedRequest.current === initialQuestion.id) return;
    askedRequest.current = initialQuestion.id;
    ask(initialQuestion.question);
  }, [initialQuestion?.id]);

  const answered = results !== null;
  const declined = answered && results.length === 0;

  const body = (
    <>
      <form
        className="ask-row"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = query.trim();
          if (trimmed) ask(trimmed);
        }}
      >
        <label className="sr-only" htmlFor={`ask-${headingId}`}>
          Ask a question about Aditya's work
        </label>
        <input
          type="search"
          id={`ask-${headingId}`}
          className="ask-input"
          placeholder="Ask about his work"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="chip ask-submit">
          Ask
        </button>
      </form>

      <div className="ask-row" role="group" aria-label="Example questions">
        {examples.map((ex) => (
          <button
            key={ex.question}
            type="button"
            className="chip"
            aria-pressed={query === ex.question}
            onClick={() => ask(ex.question)}
          >
            {ex.question}
          </button>
        ))}
      </div>

      <div className="answer" role="status" aria-live="polite">
        {variant === "panel" && query ? <p className="answer-question">{query}</p> : null}
        {polished ? (
          <>
            <div className="ask-result">
              <p>{polished.answer}</p>
            </div>
            <span className="src">
              {polished.sources.length ? `Grounded sources: ${polished.sources.join("; ")}` : "Grounded portfolio records"} · rephrased by the service
            </span>
            {polished.references.length ? (
              <ul className="ask-source-links" aria-label="Verified project and section links">
                {polished.references.map((reference) => <li key={reference.href}><a href={reference.href}>{reference.label}</a></li>)}
              </ul>
            ) : null}
          </>
        ) : null}
        {pending ? (
          <div className="ask-result">
            <p className="booth-waiting">The terminal is checking the records&hellip;</p>
          </div>
        ) : null}
        {!answered && !polished && !pending
          ? "Ask a question, and the answer comes from the portfolio records with its source attached."
          : null}
        {declined ? NO_ANSWER : null}
        {answered && !declined && !polished
          ? (variant === "panel" ? results.slice(0, 1) : results).map((match, i) => (
              <div key={`${match.kind}-${i}`}>
                <MatchBody match={match} compact={variant === "panel"} />
                <span className="src">{matchSource(match)}</span>
              </div>
            ))
          : null}
        {polishing && !polished ? (
          <span className="src booth-polishing">rephrasing the answer&hellip;</span>
        ) : null}
        {!answered && !polished && !pending ? <span className="src">No answer yet</span> : null}
      </div>
    </>
  );

  if (variant === "panel") {
    return (
      <div className="ask-box booth-panel" aria-labelledby={headingId}>
        <p className="sign" id={headingId}>
          {heading}
        </p>
        <form
          className="ask-row"
          role="search"
          onSubmit={(e) => { e.preventDefault(); const trimmed = query.trim(); if (trimmed) ask(trimmed); }}
        >
          <label className="sr-only" htmlFor={`ask-${headingId}`}>Ask a question about Aditya's work</label>
          <input type="search" id={`ask-${headingId}`} className="ask-input" placeholder="Ask about his work" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className="chip ask-submit">Ask</button>
        </form>
        <details className="ask-suggestions" ref={examplesRef}>
          <summary>Try a question</summary>
          <div className="ask-row" role="group" aria-label="Example questions">
            {examples.slice(0, 4).map((ex) => <button key={ex.question} type="button" className="chip" aria-pressed={query === ex.question} onClick={() => ask(ex.question)}>{ex.question}</button>)}
          </div>
        </details>
        <div className="answer" role="status" aria-live="polite">
          {query ? <p className="answer-question">{query}</p> : null}
          {polished ? (
            <>
              <div className="ask-result"><p>{polished.answer}</p></div>
              <span className="src">
                {polished.sources.length ? `Grounded sources: ${polished.sources.join("; ")}` : "Grounded portfolio records"} · rephrased by the service
              </span>
              {polished.references.length ? (
                <ul className="ask-source-links" aria-label="Verified project and section links">
                  {polished.references.map((reference) => <li key={reference.href}><a href={reference.href}>{reference.label}</a></li>)}
                </ul>
              ) : null}
            </>
          ) : null}
          {pending ? <div className="ask-result"><p className="booth-waiting">Checking the portfolio records…</p></div> : null}
          {!answered && !polished && !pending ? <p className="answer-empty">Ask about a project, experience, or CTA station. Answers include their source.</p> : null}
          {declined ? NO_ANSWER : null}
          {answered && !declined && !polished ? results.slice(0, 1).map((match, i) => <div key={`${match.kind}-${i}`}><MatchBody match={match} compact /><span className="src">{matchSource(match)}</span></div>) : null}
          {polishing && !polished ? <span className="src booth-polishing">rephrasing the answer…</span> : null}
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            <span className="kicker">Ask the guide</span>
            <h2 id={headingId}>{heading}</h2>
          </div>
        </div>
        <div className="ask-box">{body}</div>
      </div>
    </section>
  );
}
