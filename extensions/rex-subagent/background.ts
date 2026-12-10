// Background children: the tool call returns at once and each child's report arrives later as its own message.
// No watcher: the child's `done` promise (finish() awaiting `rex wait`) is the completion event.

export interface Background {
	id: string;
	name: string;
	block: string;
}

/**
 * Jobs still running, keyed by job id. An entry leaves the map when it settles or is abandoned,
 * so presence means unsettled and each job emits at most once.
 */
export function registry<E extends Background>(send: (text: string) => void, abandon: (job: E) => Promise<unknown>) {
	const running = new Map<string, E>();
	return {
		running,
		add(job: E, done: PromiseLike<string>) {
			running.set(job.id, job);
			const emit = (text: string) => running.delete(job.id) && send(text);
			done.then(emit, (e: any) => emit(`## ${job.name}: failed\n\n${e?.message ?? e}`));
		},
		/** Stop one unsettled job; it leaves the map first, so a report that lands later is dropped. Undefined when it is not running here. */
		async cancel(id: string): Promise<E | undefined> {
			const job = running.get(id);
			if (!job) return undefined;
			running.delete(id);
			await abandon(job);
			return job;
		},
		/** The session is ending: its sendMessage goes stale, so stop every unsettled child rather than report it. */
		async shutdown() {
			const jobs = [...running.values()];
			running.clear();
			await Promise.all(jobs.map((j) => abandon(j).catch(() => {})));
		},
	};
}
