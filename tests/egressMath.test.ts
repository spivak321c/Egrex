import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePortfolio,
  buildTranchePlan,
  classifyPoolModel,
  daysToExit,
  safeClipSize,
  singlePoolProceeds,
  solveMultiPoolSplit,
} from '../src/lib/egressMath.ts';
import type { PoolSnapshot } from '../src/lib/types.ts';

const near = (a: number, b: number, tol = 0.01) =>
  assert.ok(Math.abs(a - b) <= tol, `Expected ${a} ≈ ${b} (±${tol})`);

const makePool = (overrides: Partial<PoolSnapshot> = {}): PoolSnapshot => ({
  address: 'pool1',
  name: 'TOKEN / USDC',
  dexId: 'raydium',
  model: 'AMM',
  tvlUsd: 200_000,
  vol24hUsd: 50_000,
  feeRate: 0.0025,
  buys24h: 120,
  sells24h: 100,
  priceChange24h: 2.1,
  fdvUsd: 1_000_000,
  poolCreatedAt: '2025-01-01T00:00:00Z',
  ...overrides,
});

test('singlePoolProceeds matches constant-product AMM formula with 25 bps fee', () => {
  const proceeds = singlePoolProceeds(10_000, 200_000, 'AMM', 0.0025);
  near(proceeds, ((100_000 * 10_000) / 110_000) * 0.9975, 0.01);
});

test('safeClipSize gives exact 2% price impact on AMM pool', () => {
  const clip = safeClipSize(200_000, 'AMM', 0.02);
  near(clip, 2040.816, 0.01);
  const proceedsExFee = singlePoolProceeds(clip, 200_000, 'AMM', 0);
  const impact = 1 - proceedsExFee / clip;
  near(impact, 0.02, 1e-6);
});

test('CLMM classification applies depth haircut compared to AMM', () => {
  assert.equal(classifyPoolModel('orca', 'TOKEN/SOL Whirlpool'), 'CLMM');
  assert.equal(classifyPoolModel('raydium', 'TOKEN/USDC'), 'AMM');
  const amm = singlePoolProceeds(20_000, 200_000, 'AMM', 0.0025);
  const clmm = singlePoolProceeds(20_000, 200_000, 'CLMM', 0.0025);
  assert.ok(clmm < amm, 'CLMM conservative depth must yield lower proceeds for large exits');
});

test('solveMultiPoolSplit improves proceeds over single pool dump', () => {
  const p1 = makePool({ address: 'p1', dexId: 'raydium', tvlUsd: 200_000 });
  const p2 = makePool({ address: 'p2', dexId: 'meteora', tvlUsd: 150_000 });
  const single = singlePoolProceeds(30_000, p1.tvlUsd, 'AMM', 0.0025);
  const { totalProceedsUsd, allocations } = solveMultiPoolSplit(30_000, [p1, p2]);
  assert.equal(allocations.length, 2);
  assert.ok(totalProceedsUsd > single, `Split ${totalProceedsUsd} should beat single ${single}`);
  const sumAllocated = allocations.reduce((s, a) => s + a.sellUsd, 0);
  near(sumAllocated, 30_000, 0.05);
});

test('daysToExit returns Infinity on zero volume, never NaN', () => {
  near(daysToExit(5000, 50_000), 1, 1e-6);
  assert.equal(daysToExit(100, 0), Infinity);
});

test('buildTranchePlan breaks oversized exit into safe clips', () => {
  const plan = buildTranchePlan(20_000, [makePool({ tvlUsd: 200_000, vol24hUsd: 80_000 })], 0.02);
  assert.ok(plan !== null);
  assert.ok(plan.clips >= 9);
  assert.ok(plan.estimatedHaircutPct < 3);
});

test('analyzePortfolio isolates NO DATA holdings from totals', () => {
  const result = analyzePortfolio([
    {
      mint: 'mint1',
      symbol: 'GOOD',
      decimals: 6,
      amount: 1000,
      priceUsd: 10,
      pools: [makePool({ tvlUsd: 500_000, vol24hUsd: 400_000 })],
    },
    {
      mint: 'mint2',
      symbol: 'GHOST',
      decimals: 6,
      amount: 100,
      priceUsd: 5,
      pools: [],
    },
  ]);

  assert.equal(result.unknownCount, 1);
  near(result.paperTotalUsd, 10_000, 0.01);
  assert.equal(result.rows.find((r) => r.symbol === 'GHOST')?.verdict, 'NO DATA');
});
