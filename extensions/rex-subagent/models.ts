// pstack skills name models with Cursor slugs such as `claude-opus-5-5-xhigh-fast`.
// Resolve one to a Pi model id plus thinking level, or undefined to inherit the parent.

export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING)[number];

export interface Resolved {
	model?: string; // "provider/id", undefined = parent model
	thinking?: Thinking;
	note?: string;
}

export function resolveModel(slug: string | undefined, available: { provider: string; id: string }[]): Resolved {
	if (!slug || slug === "auto" || slug === "inherit-parent") return {};
	if (slug.includes("/")) return { model: slug }; // already a Pi id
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
