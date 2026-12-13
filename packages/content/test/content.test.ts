import { describe, expect, it } from 'vitest';
import type { Design } from '@syssim/schema';
import { NODE_KINDS } from '@syssim/schema';
import { compile, MODELS_V1, simulate, grade, levelScenarios } from '@syssim/engine';
import { PROBLEMS, LESSONS, runHarness } from '../src/index';
import { TUNED, COSTS } from '../src/reference/tuned';

describe('problem library', () => {
  it('has eighteen problems with unique slugs and complete levels', () => {
    expect(PROBLEMS).toHaveLength(18);
    expect(new Set(PROBLEMS.map((p) => p.slug)).size).toBe(18);
    for (const p of PROBLEMS) {
      expect(p.levels.length).toBeGreaterThanOrEqual(3);
      expect(p.hiddenScenarios.length).toBeGreaterThan(0);
      expect(p.checks.length).toBeGreaterThan(0);
      for (const l of p.levels) {
        expect(l.referenceCostUsd, `${p.slug} L${l.level} has no measured reference cost; run the tuner`).toBeGreaterThan(0);
        expect(l.budgetUsdMonth).toBeGreaterThan(l.referenceCostUsd!);
        expect(TUNED[p.slug]?.[String(l.level)], `${p.slug} L${l.level} is not tuned`).toBeTruthy();
        expect(COSTS[p.slug]?.[String(l.level)]).toBeTruthy();
      }
    }
  });

  it('every reference design compiles without errors and only uses known kinds', () => {
    for (const p of PROBLEMS) {
      for (const [lv, d] of Object.entries(p.referenceDesigns)) {
        const g = compile(d, MODELS_V1, {});
        const errors = g.issues.filter((i) => i.severity === 'error');
        expect(errors, `${p.slug} L${lv}: ${errors.map((e) => e.message).join('; ')}`).toHaveLength(0);
        for (const n of d.nodes) expect(NODE_KINDS).toContain(n.kind);
      }
    }
  });

  it('hidden scenario ids never collide with visible ones', () => {
    for (const p of PROBLEMS) {
      const vis = new Set(p.scenarios.map((s) => s.id));
      for (const h of p.hiddenScenarios) expect(vis.has(h.id)).toBe(false);
    }
  });

  it('every lesson’s claim holds in the engine', () => {
    for (const l of LESSONS) {
      const run = (id: string) => {
        const e = l.experiments.find((x) => x.id === id)!;
        return simulate({ design: e.design, scenario: e.scenario }).summary;
      };
      const worse = run(l.claim.worse)[l.claim.metric];
      const better = run(l.claim.better)[l.claim.metric];
      if (l.claim.metric === 'availability') expect(better, `${l.slug}: ${l.claim.text}`).toBeGreaterThan(worse + 0.005);
      else expect(better, `${l.slug}: ${l.claim.text}`).toBeLessThan(worse * 0.8);
    }
  });

  it('ships lessons that each open a sandbox design that runs', () => {
    expect(LESSONS.length).toBeGreaterThanOrEqual(8);
    for (const l of LESSONS) {
      for (const step of l.experiments) {
        const r = simulate({ design: step.design, scenario: step.scenario });
        expect(r.summary.offeredMeanRps, `${l.slug}/${step.id}`).toBeGreaterThan(0);
      }
    }
  });
});

/**
 * Discrimination: a problem a lazy design passes teaches nothing. One service, one
 * database, no cache, no queue, no redundancy must fail every problem at every level.
 */
function naive(rps: number): Design {
  return {
    schemaVersion: 1,
    groups: [],
    nodes: [
      { id: 'c', kind: 'client', label: 'Users', x: 0, y: 0, config: { rps } },
      { id: 'api', kind: 'service', label: 'API', x: 0, y: 0, config: { instances: 4, vcpu: 4 } },
      { id: 'db', kind: 'sql', label: 'DB', x: 0, y: 0, config: { instanceSize: 'large' } },
    ],
    edges: [
      { id: 'e1', source: 'c', target: 'api', kind: 'sync', protocol: 'http' },
      { id: 'e2', source: 'api', target: 'db', kind: 'sync', protocol: 'http' },
    ],
  };
}

describe('problems discriminate', () => {
  for (const p of PROBLEMS) {
    it(`${p.slug}: a naive single-box design fails`, () => {
      const lv = p.levels[0];
      const design = naive(lv.baseRps);
      const runs = levelScenarios(p, lv.level, { hidden: true }).map(({ scenario, hidden }) => ({ scenario, hidden, result: simulate({ design, scenario }) }));
      const report = grade({ problem: p, level: lv.level, design, writeup: null, runs, llmWriteupScore: null });
      expect(report.scores.passed).toBe(false);
      expect(report.findings.some((f) => f.severity === 'fail')).toBe(true);
    });
  }
});

describe('reference designs pass (level 1; the CLI runs every level)', () => {
  for (const p of PROBLEMS) {
    it(`${p.slug} L1`, () => {
      const [row] = runHarness(p, { levels: [1] });
      const bad = row.scenarios.filter((s) => !s.hidden && !s.ok).map((s) => s.id);
      expect(bad, `failing visible scenarios: ${bad.join(', ')}`).toHaveLength(0);
      expect(row.failedChecks.filter((c) => c.startsWith('error:'))).toHaveLength(0);
      expect(row.passed).toBe(true);
    });
  }
});
