'use client';
import type { Design, Problem, Scenario, ChaosEvent, Writeup, SimResult, GradeReport } from '@syssim/schema';

type Pending = { resolve: (v: never) => void; reject: (e: Error) => void; onProgress?: (f: number) => void };

export class SimRunError extends Error {
  constructor(message: string, public issues?: { message: string; nodeIds?: string[] }[]) {
    super(message);
  }
}

/** One worker per tab; the engine never blocks the canvas thread. */
class SimClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private cache = new Map<string, SimResult>();

  private get w() {
    if (!this.worker) {
      this.worker = new Worker(new URL('../../workers/sim.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent) => {
        const m = ev.data as { id: number; type: string; f?: number; result?: unknown; message?: string; issues?: never };
        const p = this.pending.get(m.id);
        if (!p) return;
        if (m.type === 'progress') p.onProgress?.(m.f ?? 0);
        else {
          this.pending.delete(m.id);
          if (m.type === 'result') p.resolve(m.result as never);
          else p.reject(new SimRunError(m.message ?? 'Simulation failed', m.issues));
        }
      };
    }
    return this.worker;
  }

  private call<T>(msg: Record<string, unknown>, onProgress?: (f: number) => void): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject, onProgress });
      this.w.postMessage({ ...msg, id });
    });
  }

  /** Deterministic, so identical inputs come from cache. */
  async simulate(i: { design: Design; scenario: Scenario; seed?: number; extraChaos?: ChaosEvent[]; sloP99Ms?: number }, onProgress?: (f: number) => void): Promise<SimResult> {
    const key = JSON.stringify([i.design, i.scenario, i.seed ?? 0, i.extraChaos ?? [], i.sloP99Ms ?? 0]);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const r = await this.call<SimResult>({ type: 'simulate', ...i }, onProgress);
    this.cache.set(key, r);
    if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value!);
    return r;
  }

  /** Practice grading on visible scenarios, in the browser. The server re-grades with hidden ones. */
  grade(i: { problem: Problem; level: number; design: Design; writeup: Writeup | null }, onProgress?: (f: number) => void) {
    return this.call<{ report: GradeReport; runs: { scenarioId: string; hidden: boolean; result: SimResult }[] }>({ type: 'grade', ...i }, onProgress);
  }
}

let client: SimClient | null = null;
export const sim = () => (client ??= new SimClient());
