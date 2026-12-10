// How deep a subagent chain may nest. Each child gets its depth through `rex split --env`; the top Pi is depth 0.
export const DEPTH_ENV = "PI_REX_SUBAGENT_DEPTH";
export const DEFAULT_MAX_DEPTH = 3;

/** This Pi's depth. Unset or malformed reads as the top Pi (0). */
export function depth(v = process.env[DEPTH_ENV]): number {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : 0;
}

/** An error message when a Pi at `current` may not start children, else undefined. */
export function refuse(current: number, max: number): string | undefined {
	if (current < max) return undefined;
	return `subagent refused: this agent is at depth ${current} and the nesting limit is ${max}, so it cannot start a child at depth ${current + 1}. Do the work yourself, or raise maxDepth in the rex-subagent config.`;
}
