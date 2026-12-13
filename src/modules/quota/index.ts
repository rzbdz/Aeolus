import type { Config } from "../../core/config.ts";
import { Architects } from "../architects/index.ts";
import { unknown, type Quota } from "../../contracts/quota.ts";
export type { Quota } from "../../contracts/quota.ts";

export class Quotas {
  private values = new Map<string, Quota>();
  private controller = new AbortController();
  stop() {
    this.controller.abort();
  }
  private pending = new Map<string, Promise<void>>();
  private active: (adapter: string) => boolean;
  private catalog: Architects;
  constructor(
    active: (adapter: string) => boolean = () => false,
    catalog = new Architects(),
  ) {
    this.catalog = catalog;
    this.active = active;
  }
  // Rolling updates can omit a window. Keep only unexpired evidence from the same account view.
  observe(adapter: string, q: Quota) {
    const old = this.values.get(adapter);
    if (old && old.checkedAt >= q.checkedAt) return;
    const windows = [...q.windows];
    if (old && q.checkedAt - old.checkedAt < 60000) {
      for (const w of old.windows)
        if (
          q.checkedAt - (w.observedAt ?? old.checkedAt) < 60000 &&
          w.minutes &&
          !windows.some((next) => next.minutes === w.minutes) &&
          (!w.resetsAt || w.resetsAt > Date.now() / 1000)
        )
          windows.push({ ...w, observedAt: w.observedAt ?? old.checkedAt });
    }
    windows.sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0));
    this.record(adapter, { ...q, windows });
  }
  record(adapter: string, q: Quota) {
    if (q.checkedAt >= (this.values.get(adapter)?.checkedAt ?? 0))
      this.values.set(adapter, q);
  }
  current(adapter: string): Quota {
    const q = this.values.get(adapter);
    if (!q) return unknown();
    if (
      Date.now() - q.checkedAt > 60000 ||
      q.windows.some(
        (w) => w.resetsAt !== undefined && w.resetsAt <= Date.now() / 1000,
      )
    )
      return { ...q, state: "unknown" };
    return q;
  }
  async refresh(cfg: Config, only?: string, automatic = false) {
    const { signal } = this.controller;
    signal.throwIfAborted();
    const adapters = this.catalog.enabled(cfg);
    await Promise.all(
      adapters.map(async ({ id: adapter, readQuota }) => {
        if (only !== undefined && adapter !== only) return;
        if (this.active(adapter)) return;
        const pending = this.pending.get(adapter);
        if (pending) return pending;
        const previous = this.values.get(adapter);
        if (automatic && previous && Date.now() - previous.checkedAt < 60000)
          return;
        const task = readQuota(cfg, signal)
          .then((q) => {
            // A worker may have started and reported a newer observation during the lookup.
            if (
              !signal.aborted &&
              this.values.get(adapter) === previous &&
              !this.active(adapter)
            )
              this.record(adapter, q);
          })
          .finally(() => this.pending.delete(adapter));
        this.pending.set(adapter, task);
        return task;
      }),
    );
    return Object.fromEntries(adapters.map(({ id }) => [id, this.current(id)]));
  }
}
