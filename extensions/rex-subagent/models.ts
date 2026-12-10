// Pick a child's model and thinking level from an ordered list of levels (task, config, role file, parent).
// pstack skills name models with Cursor slugs such as `claude-opus-5-5-xhigh-fast`; a level may give one of
// those or an exact Pi id. Pure: the caller reads the config and role file and passes what they say.

export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING)[number];

export type Source = "task" | "config agent" | "role file" | "config default" | "parent";

export interface Level {
	source: Source;
	model?: string; // Pi id "provider/id" or a Cursor slug, or a comma-separated list of them
	thinking?: Thinking;
}

export type Resolution =
	| { model?: string; fallbacks?: string[]; thinking?: Thinking; source: { model: Source; thinking: Source }; note?: string }
	/** A Pi id that matches nothing is a config mistake the caller reports; it never reaches a pane. */
	| { error: string };

const INHERIT = new Set(["auto", "inherit-parent"]);

/** Highest level first. Model and thinking each come from the first level that has one. */
export function resolve(levels: Level[], available: { provider: string; id: string }[]): Resolution {
	let model: { value: string[]; source: Source } | undefined;
	let thinking: { value: Thinking; source: Source } | undefined;
	const missed: string[] = [];
	for (const l of levels) {
		let effort = l.thinking;
		// A level's model may be an ordered list, "a, b": the child falls back to the next entry on a model error.
		const slugs = (l.model ?? "").split(",").map((s) => s.trim()).filter((s) => s && !INHERIT.has(s));
		const hits: string[] = [];
		for (const [i, slug] of slugs.entries()) {
			if (slug.includes("/")) {
				// A Pi id is exact, so a miss is a typo rather than upstream drift. The parent is already running on its id.
				if (!model && l.source !== "parent" && !available.some((a) => `${a.provider}/${a.id}` === slug))
					return { error: `unknown model "${slug}"${l.source === "task" ? "" : ` from ${l.source}`}; try pi --list-models` };
				hits.push(slug);
				continue;
			}
			let rest = slug.replace(/-fast$/, "");
			const last = rest.split("-").at(-1) as Thinking;
			if (THINKING.includes(last)) {
				if (i === 0) effort ??= last; // one thinking level per child, so only the first entry's effort counts
				rest = rest.slice(0, -(last.length + 1));
			}
			if (model) continue;
			const hit = available.find((a) => a.id === rest) ?? available.find((a) => a.id === slug);
			if (hit) hits.push(`${hit.provider}/${hit.id}`);
			else missed.push(`model "${slug}" from ${l.source} is not available in Pi`);
		}
		if (!model && hits.length) model = { value: hits, source: l.source };
		if (effort) thinking ??= { value: effort, source: l.source };
	}
	const src = { model: model?.source ?? "parent", thinking: thinking?.source ?? "parent" } as const;
	const note = missed.length ? `${missed.join("; ")}, so the child runs on the ${src.model} model` : undefined;
	const fallbacks = model?.value.slice(1) ?? [];
	return { model: model?.value[0], thinking: thinking?.value, source: src, ...(fallbacks.length && { fallbacks }), ...(note && { note }) };
}

/** How one attempt at a task ended. */
export type Attempt = "done" | "model error" | "failed" | "cancelled";

/**
 * Relaunch on the next model only when the model itself failed (child.ts wrote error.md) and one is left.
 * A child that reported, failed any other way, or was cancelled is never rerun: that could duplicate work.
 */
export const retry = (attempt: Attempt, index: number, models: number) => attempt === "model error" && index + 1 < models;
