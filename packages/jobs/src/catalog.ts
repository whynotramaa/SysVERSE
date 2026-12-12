import { Problem, type Design } from '@syssim/schema';
import { PROBLEMS } from '@syssim/content';
import { MODELS_V1, type ModelSet } from '@syssim/engine';
import { type Db, problems, modelSets, eq, and, desc } from '@syssim/db';

/**
 * Problems: built-ins from @syssim/content, overridden by published DB versions (admin edits).
 * `version` pins an exact version so a grade is reproducible.
 */
export async function resolveProblem(db: Db, slug: string, version?: number): Promise<Problem | null> {
  const rows = await db
    .select()
    .from(problems)
    .where(version === undefined ? and(eq(problems.slug, slug), eq(problems.published, true)) : and(eq(problems.slug, slug), eq(problems.version, version)))
    .orderBy(desc(problems.version))
    .limit(1);
  const builtIn = PROBLEMS.find((p) => p.slug === slug) ?? null;
  if (rows[0] && (!builtIn || rows[0].version >= builtIn.version)) return Problem.parse(rows[0].specJson);
  if (builtIn && (version === undefined || builtIn.version === version)) return builtIn;
  return null;
}

/** Every published problem, latest version each. */
export async function listProblems(db: Db): Promise<Problem[]> {
  const rows = await db.select().from(problems).where(eq(problems.published, true));
  const latest = new Map<string, Problem>();
  for (const p of PROBLEMS) latest.set(p.slug, p);
  for (const r of rows) {
    const cur = latest.get(r.slug);
    if (!cur || r.version >= cur.version) latest.set(r.slug, Problem.parse(r.specJson));
  }
  return [...latest.values()];
}

/** The model set new grades run on: the active admin set, or the built-in one. */
export async function activeModels(db: Db): Promise<ModelSet> {
  const [row] = await db.select().from(modelSets).where(eq(modelSets.active, true)).limit(1);
  return row ? (row.modelsJson as ModelSet) : MODELS_V1;
}

export async function modelsByVersion(db: Db, version: string): Promise<ModelSet | null> {
  if (version === MODELS_V1.version) return MODELS_V1;
  const [row] = await db.select().from(modelSets).where(eq(modelSets.version, version)).limit(1);
  return row ? (row.modelsJson as ModelSet) : null;
}

/** Strip a problem down to what a client may see: no hidden scenarios, no reference designs. */
export function publicProblem(p: Problem, opts: { revealHidden?: boolean } = {}) {
  const { referenceDesigns, hiddenScenarios, ...rest } = p as Problem & { hiddenScenarios: unknown[]; referenceDesigns: Record<string, Design> };
  void referenceDesigns;
  return { ...rest, hiddenScenarios: opts.revealHidden ? hiddenScenarios : [], hiddenScenarioCount: hiddenScenarios.length };
}
