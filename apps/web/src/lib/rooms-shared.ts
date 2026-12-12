export const SCORECARD_DIMENSIONS = ['requirements', 'estimation', 'high_level', 'deep_dive', 'tradeoffs', 'communication'] as const;
export const DIMENSION_LABEL: Record<(typeof SCORECARD_DIMENSIONS)[number], string> = { requirements: 'Requirements', estimation: 'Estimation', high_level: 'High-level design', deep_dive: 'Deep dive', tradeoffs: 'Trade-offs', communication: 'Communication' };
