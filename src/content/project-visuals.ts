/**
 * Small presentation maps for the six flagship project records. These name
 * documented components and their data/control paths; project claims remain
 * in projects.json and are rendered by the story renderer.
 */
export type ProjectSystemMap = {
	layout: "sync" | "gate" | "approval" | "kernel" | "circuit" | "fork";
	question: string;
	nodes: readonly { id: string; label: string; detail: string }[];
	edges: readonly { from: string; to: string; label: string }[];
};

export const projectSystemMaps: Record<string, ProjectSystemMap> = {
	"offline-sync-engine": {
		layout: "sync",
		question: "How does a retry avoid turning a missing acknowledgement into a duplicate edit?",
		nodes: [
			{ id: "edit", label: "Inspection edit", detail: "Field entry and photo slot" },
			{ id: "scope", label: "Ramp-scoped store", detail: "Keeps one inspection's work together" },
			{ id: "log", label: "Single-writer fact log", detail: "Ordered local changes" },
			{ id: "reconcile", label: "Reconnect reconcile", detail: "Idempotency and stale-version recovery" },
		],
		edges: [
			{ from: "edit", to: "scope", label: "save locally" },
			{ from: "scope", to: "log", label: "append facts" },
			{ from: "log", to: "reconcile", label: "retry after reconnect" },
		],
	},
	"inspection-platform-api": {
		layout: "gate",
		question: "Which request facts must be checked before a handler can read or write?",
		nodes: [
			{ id: "request", label: "API request", detail: "Identity, role, facility scope" },
			{ id: "resolver", label: "Per-request resolver", detail: "Reloads current access facts" },
			{ id: "gate", label: "Shared access gate", detail: "Applies role and facility rules" },
			{ id: "handler", label: "Portal handlers", detail: "Continue only after authorization" },
			{ id: "refusal", label: "Problem-details refusal", detail: "Standard structured denial" },
				{ id: "change", label: "Access assignment change", detail: "An attributable access update" },
			{ id: "audit", label: "Access audit", detail: "Filterable access-change history" },
		],
		edges: [
			{ from: "request", to: "resolver", label: "resolve" },
			{ from: "resolver", to: "gate", label: "evaluate" },
			{ from: "gate", to: "handler", label: "allow" },
			{ from: "gate", to: "refusal", label: "deny" },
				{ from: "change", to: "audit", label: "record change" },
		],
	},
	"supervised-automation": {
		layout: "approval",
		question: "What evidence should be fixed before an operator approves a write?",
		nodes: [
			{ id: "agent", label: "Agent plan", detail: "Proposed work, no write access" },
			{ id: "digest", label: "Plan digest", detail: "Stable summary for review" },
			{ id: "operator", label: "Operator approval", detail: "Explicit decision before execution" },
			{ id: "script", label: "Deterministic scripts", detail: "Only run an approved plan" },
			{ id: "journal", label: "Hash-chain journal", detail: "Records the approval and run" },
		],
		edges: [
			{ from: "agent", to: "digest", label: "propose" },
			{ from: "digest", to: "operator", label: "review" },
			{ from: "operator", to: "script", label: "approve" },
			{ from: "operator", to: "journal", label: "record decision" },
			{ from: "script", to: "journal", label: "record run" },
		],
	},
	"ece391-os-kernel": {
		layout: "kernel",
		question: "Where do program requests cross into kernel-managed resources?",
		nodes: [
			{ id: "program", label: "User program", detail: "Requests memory or a file" },
			{ id: "boundary", label: "System-call boundary", detail: "Validates the request" },
			{ id: "memory", label: "Memory manager", detail: "Allocator and free pages" },
			{ id: "filesystem", label: "File-system path", detail: "Resolves open/read operations" },
			{ id: "drivers", label: "Device drivers", detail: "Connect kernel to hardware" },
	],
		edges: [
			{ from: "program", to: "boundary", label: "system call" },
			{ from: "boundary", to: "memory", label: "allocate" },
			{ from: "boundary", to: "filesystem", label: "open/read" },
			{ from: "boundary", to: "drivers", label: "device I/O" },
		],
	},
	"ece385-fpga-pacman": {
		layout: "circuit",
		question: "How does one directional key reach movement logic across software and hardware?",
		nodes: [
			{ id: "keyboard", label: "USB keyboard", detail: "Directional key event" },
			{ id: "firmware", label: "C firmware", detail: "Reads and forwards input" },
			{ id: "cpu", label: "MicroBlaze soft CPU", detail: "Runs the game program" },
			{ id: "logic", label: "SystemVerilog logic", detail: "Movement and display timing" },
			{ id: "board", label: "FPGA board", detail: "Video and input peripherals" },
		],
		edges: [
			{ from: "keyboard", to: "firmware", label: "key event" },
			{ from: "firmware", to: "cpu", label: "input state" },
			{ from: "cpu", to: "logic", label: "movement state" },
			{ from: "logic", to: "board", label: "render and I/O" },
		],
	},
	"portfolio-atlas": {
		layout: "fork",
		question: "Which data joins keep both facades grounded in the same project records?",
		nodes: [
			{ id: "projects", label: "projects.json", detail: "Typed, published project records" },
			{ id: "atlas", label: "atlas.json + CTA data", detail: "Routes, stations, geometry" },
			{ id: "join", label: "Validated loader", detail: "Rejects missing or unpublished station slugs" },
			{ id: "dispatch", label: "Dispatch + detail", detail: "Searchable story and stable URLs" },
			{ id: "guide", label: "Guide + station cards", detail: "Retrieval over the same records" },
			{ id: "atlasView", label: "Atlas ride + explore", detail: "Project stops over the Chicago view" },
			{ id: "export", label: "Static export", detail: "Readable pages and asset fallback" },
		],
		edges: [
			{ from: "projects", to: "join", label: "project facts" },
			{ from: "atlas", to: "join", label: "station slugs" },
			{ from: "join", to: "dispatch", label: "render records" },
			{ from: "join", to: "guide", label: "retrieve records" },
			{ from: "join", to: "atlasView", label: "place project stops" },
			{ from: "dispatch", to: "export", label: "static route" },
			{ from: "atlasView", to: "export", label: "enhanced facade" },
		],
	},
};

export function hasProjectVisual(slug: string): boolean {
	return Object.prototype.hasOwnProperty.call(projectSystemMaps, slug);
}
