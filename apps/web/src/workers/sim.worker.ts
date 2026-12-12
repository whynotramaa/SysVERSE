/// <reference lib="webworker" />
import { simulate, SimError } from '@syssim/engine';
import { gradeDesign } from '@syssim/content/pipeline';
import type { Design, Problem, Scenario, ChaosEvent, Writeup } from '@syssim/schema';

export type WorkerRequest =
  | { id: number; type: 'simulate'; design: Design; scenario: Scenario; seed?: number; extraChaos?: ChaosEvent[]; sloP99Ms?: number }
  | { id: number; type: 'grade'; problem: Problem; level: number; design: Design; writeup: Writeup | null };

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const m = ev.data;
  try {
    if (m.type === 'simulate') {
      let last = 0;
      const t0 = performance.now();
      const result = simulate({
        design: m.design,
        scenario: m.scenario,
        seed: m.seed,
        extraChaos: m.extraChaos,
        sloP99Ms: m.sloP99Ms,
        onProgress: (f) => {
          if (f - last >= 0.05) {
            last = f;
            self.postMessage({ id: m.id, type: 'progress', f });
          }
        },
      });
      self.postMessage({ id: m.id, type: 'result', result, ms: performance.now() - t0 });
    } else {
      const out = gradeDesign({
        problem: m.problem,
        level: m.level,
        design: m.design,
        writeup: m.writeup,
        hidden: false,
        onScenario: (done, total) => self.postMessage({ id: m.id, type: 'progress', f: done / total }),
      });
      self.postMessage({ id: m.id, type: 'result', result: out });
    }
  } catch (e) {
    const issues = e instanceof SimError ? (e as SimError & { issues?: unknown }).issues : undefined;
    self.postMessage({ id: m.id, type: 'error', message: e instanceof Error ? e.message : String(e), issues });
  }
};
