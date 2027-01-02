"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Project } from "@/content/schema";
import { projectSystemMaps, type ProjectSystemMap } from "@/content/project-visuals";
import styles from "./ProjectVisuals.module.css";

const demoHeadings: Record<string, string> = {
	"offline-sync-engine": "Walk an inspection edit through an offline queue",
	"inspection-platform-api": "Trace a role and facility check",
	"supervised-automation": "Walk through the human approval gate",
	"ece391-os-kernel": "Step across a system-call boundary",
	"ece385-fpga-pacman": "Trace one directional input",
	"portfolio-atlas": "Switch the same project record between views",
};

export function ProjectArchitecture({ project }: { project: Project }) {
	const visual = projectSystemMaps[project.slug];
	if (!visual) return null;

	return (
		<section className={`${styles.storyVisual} project-story-visual`} aria-labelledby={`architecture-${project.slug}`}>
			<div className={styles.storyVisualHeading}>
				<div>
					<p className={styles.eyebrow}>System map · documented components</p>
					<h2 id={`architecture-${project.slug}`}>How the parts connect</h2>
				</div>
				<p>Component labels and paths summarize the public project record. This map explains the design; it is not a live system trace.</p>
			</div>
			<div className={`${styles.architecture} ${styles[visual.layout]}`} role="group" aria-label={`${project.title} component and connection map`}>
				<div className={styles.diagramViewport} role="region" aria-label="Diagram. Scroll horizontally to follow the component connections." tabIndex={0}>
				<svg className={styles.diagram} viewBox={`0 0 ${Math.min(4, visual.nodes.length) * 210 + 70} ${Math.ceil(visual.nodes.length / 4) * 88 + 30}`} aria-hidden="true" focusable="false">
					<defs><marker id={`arrow-${project.slug}`} markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6" /></marker></defs>
					{visual.edges.map((edge) => {
						const fromIndex = visual.nodes.findIndex((node) => node.id === edge.from);
						const toIndex = visual.nodes.findIndex((node) => node.id === edge.to);
						const x1 = 35 + (fromIndex % 4) * 210;
						const y1 = 35 + Math.floor(fromIndex / 4) * 88;
						const x2 = 35 + (toIndex % 4) * 210;
						const y2 = 35 + Math.floor(toIndex / 4) * 88;
						return <path key={`${edge.from}-${edge.to}`} d={`M${x1} ${y1} L${x2} ${y2}`} markerEnd={`url(#arrow-${project.slug})`} />;
					})}
					{visual.nodes.map((node, index) => {
						const x = 35 + (index % 4) * 210;
						const y = 35 + Math.floor(index / 4) * 88;
						return <g key={node.id}>
							<circle cx={x} cy={y} r="7" />
							<text x={x} y={y + 24} textAnchor="middle">{node.label}</text>
						</g>;
					})}
				</svg>
				</div>
				<ol className={styles.componentNodes}>
					{visual.nodes.map((node, index) => {
						const outputs = visual.edges.filter((edge) => edge.from === node.id);
						return <li key={node.id}>
							<span className={styles.nodeIndex}>{String(index + 1).padStart(2, "0")}</span>
							<strong>{node.label}</strong>
							<p>{node.detail}</p>
							{outputs.length ? <ul aria-label={`Connections from ${node.label}`}>{outputs.map((edge) => <li key={`${edge.to}-${edge.label}`}><span>{edge.label}</span><span aria-hidden="true">→</span><b>{visual.nodes.find((entry) => entry.id === edge.to)?.label}</b></li>)}</ul> : null}
						</li>;
					})}
				</ol>
				<details className={styles.reflection}>
					<summary>Design question</summary>
					<p>{visual.question}</p>
				</details>
			</div>
		</section>
	);
}

export function ProjectWalkthrough({ project }: { project: Project }) {
	const visual = projectSystemMaps[project.slug];
	if (!visual) return null;
	return <WalkthroughInner key={project.slug} project={project} layout={visual.layout} />;
}

function WalkthroughInner({ project, layout }: { project: Project; layout: ProjectSystemMap["layout"] }) {
	const [ready, setReady] = useState(false);
	useEffect(() => setReady(true), []);

	return (
		<section className={`${styles.demoSection} project-demo-section`} aria-labelledby={`demo-${project.slug}`}>
			<div className={styles.demoHeading}>
				<div>
					<p className={styles.eyebrow}>Local model · no service calls</p>
					<h2 id={`demo-${project.slug}`}>Try the idea</h2>
					<p className={styles.demoLabel}>{demoHeadings[project.slug]}</p>
				</div>
				<p>This small walkthrough models one documented decision. It runs in this page and does not connect to project systems.</p>
			</div>
			{ready ? (
				<DemoByType project={project} layout={layout} />
			) : (
				<p className={styles.noScript}>This walkthrough needs JavaScript. The project decisions and result remain available above.</p>
			)}
		</section>
	);
}

function DemoByType({ project, layout }: { project: Project; layout: ProjectSystemMap["layout"] }) {
	switch (layout) {
		case "sync": return <OfflineDemo />;
		case "gate": return <AccessDemo />;
		case "approval": return <ApprovalDemo />;
		case "kernel": return <KernelDemo />;
		case "circuit": return <CircuitDemo />;
		case "fork": return <FacadeDemo project={project} />;
	}
}

function DemoFrame({ slug, children }: { slug: string; children: ReactNode }) {
	return <div className={styles.demoFrame} data-demo={slug}>{children}</div>;
}

function OfflineDemo() {
	const [online, setOnline] = useState(false);
	const [ramp, setRamp] = useState("A");
	const [queues, setQueues] = useState<Record<string, string[]>>({ A: [], B: [] });
	const [status, setStatus] = useState("Connection is off. Add an edit to see it stay in the selected ramp's local queue.");
	const queue = queues[ramp] ?? [];
	const add = (label: string) => {
		setQueues((current) => ({ ...current, [ramp]: [...(current[ramp] ?? []), label] }));
		setStatus(`${label} was added to Ramp ${ramp}'s local queue.`);
	};
	const reconcile = () => {
		if (!online || queue.length === 0) return;
		setQueues((current) => ({ ...current, [ramp]: [] }));
		setStatus(`${queue.length} queued change${queue.length === 1 ? "" : "s"} marked reconciled in this local walkthrough.`);
	};
	return (
		<DemoFrame slug="offline-queue">
			<div className={styles.demoControls}>
				<label>Example scope<select value={ramp} onChange={(event) => setRamp(event.target.value)}><option value="A">Ramp A</option><option value="B">Ramp B</option></select></label>
				<button type="button" className={styles.toggle} aria-pressed={online} onClick={() => { setOnline((value) => !value); setStatus(online ? "Connection is off. New edits remain local." : "Connection is on. Queued changes are ready to reconcile."); }}>{online ? "Connection on" : "Connection off"}</button>
			</div>
			<div className={styles.buttonRow}>
				<button type="button" onClick={() => add("Inspection edit")}>Add inspection edit</button>
				<button type="button" onClick={() => add("Photo slot")}>Add photo slot</button>
				<button type="button" disabled={!online || queue.length === 0} onClick={reconcile}>Reconcile this ramp</button>
			</div>
			<div className={styles.queuePanel}>
				<div><strong>Ramp {ramp}</strong><span>{queue.length} pending</span></div>
				{queue.length ? <ol>{queue.map((item, index) => <li key={`${item}-${index}`}>{item} <small>local</small></li>)}</ol> : <p>No pending changes in this example scope.</p>}
			</div>
			<p className={styles.liveStatus} role="status" aria-live="polite">{status}</p>
		</DemoFrame>
	);
}

function AccessDemo() {
	const [roleAllowed, setRoleAllowed] = useState(true);
	const [facilityMatches, setFacilityMatches] = useState(true);
	const [evaluated, setEvaluated] = useState(false);
	const [auditCount, setAuditCount] = useState(0);
	const allowed = roleAllowed && facilityMatches;
	return (
		<DemoFrame slug="request-gate">
			<p className={styles.demoHint}>These switches are abstract request conditions, not real roles or facility names.</p>
			<div className={styles.checkGrid}>
				<button type="button" className={styles.check} aria-pressed={roleAllowed} onClick={() => { setRoleAllowed((value) => !value); setEvaluated(false); }}><span>Role condition</span><strong>{roleAllowed ? "Pass" : "Fail"}</strong></button>
				<button type="button" className={styles.check} aria-pressed={facilityMatches} onClick={() => { setFacilityMatches((value) => !value); setEvaluated(false); }}><span>Facility scope</span><strong>{facilityMatches ? "Match" : "Mismatch"}</strong></button>
			</div>
			<div className={styles.buttonRow}>
				<button type="button" onClick={() => setEvaluated(true)}>Evaluate request</button>
				<button type="button" onClick={() => setAuditCount((count) => count + 1)}>Record access change</button>
			</div>
			{evaluated ? <div className={`${styles.resultPanel} ${allowed ? styles.allowed : styles.denied}`} role="status" aria-live="polite">{allowed ? <><strong>Request passes the shared gate</strong><span>Both abstract checks passed in this local model.</span></> : <><strong>Request refused</strong><code>{'{ "type": "about:blank", "title": "Access refused", "status": 403 }'}</code></>}</div> : <p className={styles.liveStatus} role="status">The shared gate evaluates both conditions for this request.</p>}
			<p className={styles.liveStatus} role="status" aria-live="polite">Local audit entries: {auditCount}</p>
		</DemoFrame>
	);
}

function ApprovalDemo() {
	const [phase, setPhase] = useState<"draft" | "review" | "approved" | "simulated">("draft");
	return (
		<DemoFrame slug="approval-gate">
			<div className={styles.approvalSteps} aria-label="Approval sequence">
				{["Agent plan", "Operator review", "Deterministic script"].map((step, index) => <div key={step} data-active={phase === ["review", "approved", "simulated"][index]}><span>{String(index + 1).padStart(2, "0")}</span><strong>{step}</strong></div>)}
			</div>
			<p className={styles.liveStatus} role="status" aria-live="polite">{phase === "draft" ? "No write step is available before review." : phase === "review" ? "Review the proposed plan before any script can run." : phase === "approved" ? "The local plan is approved. The script is still waiting for your action." : "The walkthrough completed a local state change. No external script ran."}</p>
			<div className={styles.buttonRow}>
				{phase === "draft" ? <button type="button" onClick={() => setPhase("review")}>Show plan digest</button> : null}
				{phase === "review" ? <button type="button" onClick={() => setPhase("approved")}>Approve plan</button> : null}
				{phase === "approved" ? <button type="button" onClick={() => setPhase("simulated")}>Run local walkthrough</button> : null}
				{phase === "simulated" ? <button type="button" onClick={() => setPhase("draft")}>Start over</button> : null}
			</div>
		</DemoFrame>
	);
}

function KernelDemo() {
	const [operation, setOperation] = useState<"malloc" | "open">("malloc");
	const [step, setStep] = useState(0);
	const path = operation === "malloc"
		? ["Program requests memory", "Request crosses the system-call boundary", "Kernel allocator tracks and assigns free pages", "The program receives its allocated pages"]
		: ["Program requests a file", "Request crosses the system-call boundary", "Kernel open path handles the file request", "The program receives the result"];
	return (
		<DemoFrame slug="kernel-path">
			<label>System call<select value={operation} onChange={(event) => { setOperation(event.target.value as "malloc" | "open"); setStep(0); }}><option value="malloc">malloc</option><option value="open">open</option></select></label>
			<ol className={styles.trace} aria-label={`${operation} system call path`}>
				{path.map((item, index) => <li key={item} data-active={index === step} data-complete={index < step}><span>{index === step ? "Now" : index < step ? "Done" : String(index + 1).padStart(2, "0")}</span>{item}</li>)}
			</ol>
			<div className={styles.buttonRow}><button type="button" disabled={step === path.length - 1} onClick={() => setStep((current) => Math.min(current + 1, path.length - 1))}>Next step</button><button type="button" onClick={() => setStep(0)}>Restart trace</button></div>
			<p className={styles.liveStatus} role="status" aria-live="polite">Step {step + 1} of {path.length}. This is a conceptual trace, not an executing kernel.</p>
		</DemoFrame>
	);
}

function CircuitDemo() {
	const [position, setPosition] = useState({ x: 2, y: 1 });
	const [lastInput, setLastInput] = useState("No key selected yet");
	const move = (label: string, dx: number, dy: number) => {
		setPosition((current) => ({ x: Math.max(0, Math.min(4, current.x + dx)), y: Math.max(0, Math.min(2, current.y + dy)) }));
		setLastInput(`Local input: ${label}`);
	};
	return (
		<DemoFrame slug="input-path">
			<div className={styles.circuitFlow} aria-label="Input path from keyboard to movement logic"><span>Keyboard input</span><i aria-hidden="true">→</i><span>C game logic</span><i aria-hidden="true">→</i><span>SystemVerilog movement logic</span></div>
			<div className={styles.boardAndControls}>
				<div className={styles.board} role="img" aria-label={`Simple 5 by 3 movement grid, marker at column ${position.x + 1}, row ${position.y + 1}`}>
					{Array.from({ length: 15 }, (_, index) => <span key={index} data-marker={index === position.y * 5 + position.x} aria-hidden="true" />)}
				</div>
				<div className={styles.directionControls} aria-label="Directional input">
					<button type="button" aria-label="Move up" onClick={() => move("up", 0, -1)}>↑</button>
					<button type="button" aria-label="Move left" onClick={() => move("left", -1, 0)}>←</button>
					<button type="button" aria-label="Move down" onClick={() => move("down", 0, 1)}>↓</button>
					<button type="button" aria-label="Move right" onClick={() => move("right", 1, 0)}>→</button>
				</div>
			</div>
			<p className={styles.liveStatus} role="status" aria-live="polite">{lastInput}. Marker position: column {position.x + 1}, row {position.y + 1}.</p>
		</DemoFrame>
	);
}

function FacadeDemo({ project }: { project: Project }) {
	const [view, setView] = useState<"dispatch" | "atlas">("dispatch");
	return (
		<DemoFrame slug="shared-record">
			<div className={styles.buttonRow} role="group" aria-label="Choose a project view">
				<button type="button" aria-pressed={view === "dispatch"} onClick={() => setView("dispatch")}>Dispatch record</button>
				<button type="button" aria-pressed={view === "atlas"} onClick={() => setView("atlas")}>Atlas station</button>
			</div>
			<article className={`${styles.recordPreview} ${view === "atlas" ? styles.stationPreview : ""}`}>
				<span className={styles.recordLine}>{view === "atlas" ? `${project.line} line · project station` : "Project index · shared record"}</span>
				<h3>{project.title}</h3>
				<p>{project.summary}</p>
				{view === "atlas" ? <span className={styles.stationDot} aria-hidden="true" /> : null}
			</article>
			<p className={styles.liveStatus} role="status" aria-live="polite">Both views in this walkthrough use the same project record.</p>
		</DemoFrame>
	);
}
