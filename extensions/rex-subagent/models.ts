// Pick a child's model and thinking level from an ordered list of levels (task, config, role file, parent).
// pstack skills name models with Cursor slugs such as `claude-opus-5-5-xhigh-fast`; a level may give one of
// those or an exact Pi id. Pure: the caller reads the config and role file and passes what they say.

export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING)[number];

export type Source = "task" | "config agent" | "role file" | "config default" | "parent";

export interface Level {
	source: Source;
	model?: string; // Pi id "provider/id" or a Cursor slug
	thinking?: Thinking;
}

export type Resolution =
	| { model?: string; thinking?: Thinking; source: { model: Source; thinking: Source }; note?: string }
	/** A Pi id that matches nothing is a config mistake the caller reports; it never reaches a pane. */
	| { error: string };

const INHERIT = new Set(["auto", "inherit-parent"]);

/** Highest level first. Model and thinking each come from the first level that has one. */
export function resolve(levels: Level[], available: { provider: string; id: string }[]): Resolution {
	let model: { value: string; source: Source } | undefined;
	let thinking: { value: Thinking; source: Source } | undefined;
	const missed: string[] = [];
	for (const l of levels) {
		let effort = l.thinking;
		const slug = l.model && !INHERIT.has(l.model) ? l.model : undefined;
		if (slug?.includes("/")) {
			// A Pi id is exact, so a miss is a typo rather than upstream drift. The parent is already running on its id.
			if (!model && l.source !== "parent" && !available.some((a) => `${a.provider}/${a.id}` === slug))
				return { error: `unknown model "${slug}"${l.source === "task" ? "" : ` from ${l.source}`}; try pi --list-models` };
			model ??= { value: slug, source: l.source };
		} else if (slug) {
			let rest = slug.replace(/-fast$/, "");
			const last = rest.split("-").at(-1) as Thinking;
			if (THINKING.includes(last)) {
				effort ??= last;
				rest = rest.slice(0, -(last.length + 1));
			}
			if (!model) {
				const hit = available.find((a) => a.id === rest) ?? available.find((a) => a.id === slug);
				if (hit) model = { value: `${hit.provider}/${hit.id}`, source: l.source };
				else missed.push(`model "${slug}" from ${l.source} is not available in Pi`);
			}
		}
		if (effort) thinking ??= { value: effort, source: l.source };
	}
	const src = { model: model?.source ?? "parent", thinking: thinking?.source ?? "parent" } as const;
	const note = missed.length ? `${missed.join("; ")}, so the child runs on the ${src.model} model` : undefined;
	return { model: model?.value, thinking: thinking?.value, source: src, ...(note && { note }) };
}
