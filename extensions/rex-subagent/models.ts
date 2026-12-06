// pstack skills name models with Cursor slugs such as `claude-opus-5-5-xhigh-fast`.
// Resolve one to a Pi model id plus thinking level, or undefined to inherit the parent.

export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING)[number];

export interface Resolved {
	model?: string; // "provider/id", undefined = parent model
	thinking?: Thinking;
	note?: string;
}

/** A Pi id that matches nothing is a config mistake the caller reports; it never reaches a pane. */
export type Resolution = Resolved | { error: string };

export function resolveModel(slug: string | undefined, available: { provider: string; id: string }[]): Resolution {
	if (!slug || slug === "auto" || slug === "inherit-parent") return {};
	if (slug.includes("/")) {
		// A Pi id is exact, so a miss is a typo rather than upstream drift.
		if (available.some((m) => `${m.provider}/${m.id}` === slug)) return { model: slug };
		return { error: `unknown model "${slug}"; try pi --list-models` };
	}
	let rest = slug.replace(/-fast$/, "");
	let thinking: Thinking | undefined;
	const last = rest.split("-").at(-1) as Thinking;
	if (THINKING.includes(last)) {
		thinking = last;
		rest = rest.slice(0, -(last.length + 1));
	}
	const hit = available.find((m) => m.id === rest) ?? available.find((m) => m.id === slug);
	if (hit) return { model: `${hit.provider}/${hit.id}`, thinking };
	return { thinking, note: `model "${slug}" is not available in Pi, so the child runs on the parent model` };
}
