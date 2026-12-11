import type { BuildingParams } from '@udomstr/solver';

/** Browser guardrail; sparse/AMD analysis is designed for 30,000+ joints. */
export const MAX_NODES = 50_000;

export function gridNodeCount(params: Pick<BuildingParams, 'xSpans' | 'ySpans' | 'storyHeights'>) {
  return (params.xSpans.length + 1) * (params.ySpans.length + 1) * (params.storyHeights.length + 1);
}
