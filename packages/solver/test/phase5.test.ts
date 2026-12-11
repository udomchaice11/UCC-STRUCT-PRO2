import { describe, expect, it } from 'vitest';
import { benchmarks, runVerificationBenchmarks } from '../src';

describe('Phase 5 verification registry', () => {
  it('publishes five passing theory cases while keeping every real-program comparison pending', () => {
    const registered = benchmarks.filter((benchmark) => benchmark.phase === 5);
    const results = runVerificationBenchmarks();
    expect(registered.map((benchmark) => benchmark.id)).toEqual(['portal', 'continuous-beam', 'shear-building-modal', 'timoshenko-plate', 'aisc-pdelta']);
    expect(results).toHaveLength(5);
    expect(results.every((result) => result.passed)).toBe(true);
    expect(results.every((result) => result.externalStatus === 'pending')).toBe(true);
    expect(registered.every((benchmark) => benchmark.external?.template === 'packages/solver/benchmarks/verification/actual-results-template.csv')).toBe(true);
  });
});
