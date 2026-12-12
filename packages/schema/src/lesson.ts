import { z } from 'zod';
import { Design } from './design';
import { Scenario } from './scenario';
import { Concept } from './problem';

/** A summary metric a lesson makes a claim about. */
export const LessonMetric = z.enum(['availability', 'p99Ms', 'p50Ms', 'staleReadRatio', 'dataLossRatio', 'maxQueueLagSec', 'monthlyCostUsd', 'retryAmplification']);
export type LessonMetric = z.infer<typeof LessonMetric>;

export const Experiment = z.object({
  id: z.string(),
  title: z.string(),
  /** What to look at while it runs. */
  watch: z.string(),
  design: Design,
  scenario: Scenario,
});
export type Experiment = z.infer<typeof Experiment>;

export const Lesson = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  concept: Concept,
  minutes: z.number().int().min(1),
  summary: z.string(),
  /** Short paragraphs. Plain text; the UI renders paragraphs and `code`. */
  body: z.array(z.string()).min(1),
  experiments: z.array(Experiment).min(2),
  /**
   * The lesson's point, checked by tests against the engine: running `better` gives a
   * strictly better `metric` than `worse` (lower is better unless the metric is availability).
   */
  claim: z.object({ worse: z.string(), better: z.string(), metric: LessonMetric, text: z.string() }),
  /** Problems where this lesson pays off. */
  practice: z.array(z.string()).default([]),
});
export type Lesson = z.infer<typeof Lesson>;
export type LessonInput = z.input<typeof Lesson>;
