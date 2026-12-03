import type {
  AnalyzedHolding,
  HoldingInput,
  ImpactCurvePoint,
  PoolAllocation,
  PoolModelType,
  PoolSnapshot,
  PortfolioAuditResult,
  RiskFlag,
  TranchePlan,
  Verdict,
} from './types.ts';

export const DEFAULT_FEE_AMM = 0.0025; // 25 bps standard AMM swap fee
export const DEFAULT_FEE_CLMM = 0.002; // 20 bps typical CLMM pool tier
export const CLMM_DEPTH_FACTOR = 0.65; // Concentrated liquidity effective depth haircut for full-size exits
export const ADV_PARTICIPATION_CAP = 0.1; // 10% of 24h pool volume per day

export function classifyPoolModel(dexId: string, poolName = ''): PoolModelType {
  const s = `${dexId} ${poolName}`.toLowerCase();
  if (
    s.includes('clmm') ||
    s.includes('whirlpool') ||
    s.includes('orca') ||
    s.includes('dlmm') ||
    s.includes('concentrated')
  ) {
    return 'CLMM';
  }
  return 'AMM';
}

export function defaultPoolFee(dexId: string, model: PoolModelType): number {
  const s = dexId.toLowerCase();
  if (s.includes('meteora') && model === 'CLMM') return 0.002;
  if (s.includes('orca')) return 0.002;
  if (s.includes('raydium') && model === 'CLMM') return 0.0025;
  if (s.includes('pump')) return 0.0025;
  return model === 'CLMM' ? DEFAULT_FEE_CLMM : DEFAULT_FEE_AMM;
}

/**
 * Effective one-sided reserve available for absorbing a large market sell.
 * Standard constant-product AMM holds 50% of TVL on each side.
 * CLMM pools concentrate liquidity near spot, meaning deep exits traverse thin out-of-range ticks;
 * we apply CLMM_DEPTH_FACTOR to avoid overstating realizable exit depth.
 */
export function effectiveSideReserve(pool: Pick<PoolSnapshot, 'tvlUsd' | 'model'>): number {
  if (!(pool.tvlUsd > 0)) return 0;
  const baseSide = pool.tvlUsd / 2;
  return pool.model === 'CLMM' ? baseSide * CLMM_DEPTH_FACTOR : baseSide;
}

/**
 * USD received for selling `sellUsd` into a single pool with effective side reserve `side` and fee `feeRate`.
 */
export function singlePoolProceeds(
  sellUsd: number,
  tvlUsd: number,
  model: PoolModelType = 'AMM',
  feeRate = DEFAULT_FEE_AMM,
): number {
  if (!(sellUsd > 0) || !(tvlUsd > 0)) return 0;
  const s = effectiveSideReserve({ tvlUsd, model });
  return ((s * sellUsd) / (s + sellUsd)) * (1 - feeRate);
}

/**
 * Largest sale (USD) whose price impact (excluding fee) stays under `maxImpact`.
 */
export function safeClipSize(
  tvlUsd: number,
  model: PoolModelType = 'AMM',
  maxImpact = 0.02,
): number {
  if (!(tvlUsd > 0) || !(maxImpact > 0 && maxImpact < 1)) return 0;
  const s = effectiveSideReserve({ tvlUsd, model });
  return (s * maxImpact) / (1 - maxImpact);
}

/**
 * Days required to exit `valueUsd` while keeping participation <= `share` of 24h volume.
 */
export function daysToExit(
  valueUsd: number,
  vol24hUsd: number,
  share = ADV_PARTICIPATION_CAP,
): number {
  if (!(valueUsd > 0)) return 0;
  if (!(vol24hUsd > 0) || !(share > 0)) return Infinity;
  return valueUsd / (vol24hUsd * share);
}

export function classifyVerdict(haircut: number, days: number): Verdict {
  if (haircut >= 0.1 || days > 7) return 'ILLIQUID';
  if (haircut >= 0.02 || days > 1) return 'THIN';
  return 'LIQUID';
}

/**
 * Solves optimal multi-pool split routing via Lagrange marginal-price equalization:
 * Maximizes sum_i (1 - f_i) * (s_i * x_i) / (s_i + x_i) subject to sum_i x_i = totalSellUsd, x_i >= 0.
 */
export function solveMultiPoolSplit(
  totalSellUsd: number,
  pools: PoolSnapshot[],
): { totalProceedsUsd: number; allocations: PoolAllocation[] } {
  const activePools = pools
    .filter((p) => p.tvlUsd > 0)
    .slice(0, 6)
    .map((p) => ({
      pool: p,
      side: effectiveSideReserve(p),
      fee: p.feeRate > 0 && p.feeRate < 0.1 ? p.feeRate : defaultPoolFee(p.dexId, p.model),
    }))
    .filter((item) => item.side > 0);

  if (!(totalSellUsd > 0) || activePools.length === 0) {
    return { totalProceedsUsd: 0, allocations: [] };
  }

  if (activePools.length === 1) {
    const only = activePools[0];
    const proceeds = ((only.side * totalSellUsd) / (only.side + totalSellUsd)) * (1 - only.fee);
    const impactPct = (1 - proceeds / (1 - only.fee) / totalSellUsd) * 100;
    return {
      totalProceedsUsd: proceeds,
      allocations: [
        {
          poolAddress: only.pool.address,
          dexId: only.pool.dexId,
          poolName: only.pool.name,
          model: only.pool.model,
          sellUsd: totalSellUsd,
          sharePct: 100,
          proceedsUsd: proceeds,
          impactPct,
        },
      ],
    };
  }

  const maxLambda = Math.max(...activePools.map((p) => 1 - p.fee));
  let lo = 1e-12;
  let hi = maxLambda;

  const sumForLambda = (lambda: number) => {
    let total = 0;
    for (const item of activePools) {
      const ratio = (1 - item.fee) / lambda;
      if (ratio > 1) {
        total += item.side * (Math.sqrt(ratio) - 1);
      }
    }
    return total;
  };

  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    const allocated = sumForLambda(mid);
    if (allocated > totalSellUsd) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const lambda = (lo + hi) / 2;
  const rawXs = activePools.map((item) => {
    const ratio = (1 - item.fee) / lambda;
    return ratio > 1 ? item.side * (Math.sqrt(ratio) - 1) : 0;
  });

  const rawSum = rawXs.reduce((a, b) => a + b, 0);
  const scale = rawSum > 0 ? totalSellUsd / rawSum : 0;

  let totalProceedsUsd = 0;
  const allocations: PoolAllocation[] = [];

  activePools.forEach((item, idx) => {
    const sellUsd = rawXs[idx] * scale;
    if (sellUsd <= 0.01) return;
    const proceedsUsd = ((item.side * sellUsd) / (item.side + sellUsd)) * (1 - item.fee);
    const impactPct = (1 - proceedsUsd / (1 - item.fee) / sellUsd) * 100;
    totalProceedsUsd += proceedsUsd;
    allocations.push({
      poolAddress: item.pool.address,
      dexId: item.pool.dexId,
      poolName: item.pool.name,
      model: item.pool.model,
      sellUsd,
      sharePct: (sellUsd / totalSellUsd) * 100,
      proceedsUsd,
      impactPct,
    });
  });

  allocations.sort((a, b) => b.sellUsd - a.sellUsd);
  return { totalProceedsUsd, allocations };
}

/**
 * Generates an actionable TWAP tranche execution schedule that keeps each clip
 * under `maxImpact` and respects the 10% 24h ADV participation cap.
 */
export function buildTranchePlan(
  valueUsd: number,
  pools: PoolSnapshot[],
  maxImpact = 0.02,
): TranchePlan | null {
  const active = pools.filter((p) => p.tvlUsd > 0);
  if (!(valueUsd > 0) || active.length === 0) return null;

  const combinedSafeClip = active
    .slice(0, 5)
    .reduce((acc, p) => acc + safeClipSize(p.tvlUsd, p.model, maxImpact), 0);

  const totalVol24h = active.reduce((acc, p) => acc + Math.max(0, p.vol24hUsd), 0);
  const avgFee =
    active.reduce((acc, p) => acc + (p.feeRate || defaultPoolFee(p.dexId, p.model)) * p.tvlUsd, 0) /
    active.reduce((acc, p) => acc + p.tvlUsd, 0);

  const impactClips = combinedSafeClip > 0 ? Math.ceil(valueUsd / combinedSafeClip) : 1;
  const advDays = daysToExit(valueUsd, totalVol24h, ADV_PARTICIPATION_CAP);
  const minHoursForAdv = Number.isFinite(advDays) ? Math.max(0, advDays * 24) : 24;

  const clips = Math.min(48, Math.max(1, impactClips));
  const clipUsd = valueUsd / clips;
  const totalHours = clips === 1 ? 0 : Math.max(clips * 0.25, Math.min(168, minHoursForAdv));
  const intervalHours = clips > 1 ? totalHours / (clips - 1) : 0;

  const { totalProceedsUsd: perClipProceeds } = solveMultiPoolSplit(clipUsd, active);
  const estimatedProceedsUsd = Math.min(valueUsd * (1 - avgFee), perClipProceeds * clips);
  const estimatedHaircutPct = Math.max(0, (1 - estimatedProceedsUsd / valueUsd) * 100);

  return {
    clips,
    clipUsd,
    intervalHours,
    totalHours,
    estimatedProceedsUsd,
    estimatedHaircutPct,
  };
}

export function buildImpactCurve(
  referenceMaxUsd: number,
  pools: PoolSnapshot[],
  steps = 12,
): ImpactCurvePoint[] {
  const active = pools.filter((p) => p.tvlUsd > 0);
  if (active.length === 0) return [];
  const top = active[0];
  const maxSell = Math.max(referenceMaxUsd * 1.25, 10000);
  const points: ImpactCurvePoint[] = [];

  for (let i = 1; i <= steps; i++) {
    const sellUsd = (maxSell * i) / steps;
    const single = singlePoolProceeds(
      sellUsd,
      top.tvlUsd,
      top.model,
      top.feeRate || defaultPoolFee(top.dexId, top.model),
    );
    const { totalProceedsUsd: split } = solveMultiPoolSplit(sellUsd, active);
    const singleImpact = Math.max(0, (1 - single / sellUsd) * 100);
    const splitImpact = Math.max(0, (1 - split / sellUsd) * 100);
    points.push({
      sellUsd,
      singlePoolImpactPct: Math.min(99.9, singleImpact),
      splitRouteImpactPct: Math.min(99.9, splitImpact),
    });
  }
  return points;
}

export function computeRiskFlags(
  pools: PoolSnapshot[],
  totalTvlUsd: number,
  days: number,
  fdvUsd: number | null,
  nowMs = Date.now(),
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (pools.length === 0) return flags;

  const top = pools[0];
  const topShare = totalTvlUsd > 0 ? top.tvlUsd / totalTvlUsd : 1;

  if (pools.length === 1 || topShare > 0.92) {
    flags.push({
      code: 'SINGLE_POOL_TRAP',
      label: 'Single-pool dependency',
      detail: `${(topShare * 100).toFixed(0)}% of observed liquidity sits in ${top.dexId || 'one pool'}.`,
      severity: 'high',
    });
  }

  const totalTx = top.buys24h + top.sells24h;
  if (totalTx >= 20 && top.sells24h / totalTx >= 0.6) {
    const sellPct = ((top.sells24h / totalTx) * 100).toFixed(0);
    flags.push({
      code: 'SELL_FLOW_IMBALANCE',
      label: 'Net sell-pressure skew',
      detail: `${sellPct}% of 24h swaps (${top.sells24h}/${totalTx}) on the primary pool are sells.`,
      severity: 'medium',
    });
  }

  if (top.poolCreatedAt) {
    const ageDays = (nowMs - Date.parse(top.poolCreatedAt)) / 86_400_000;
    if (Number.isFinite(ageDays) && ageDays >= 0 && ageDays < 7) {
      flags.push({
        code: 'YOUNG_POOL',
        label: 'Pool under 7 days old',
        detail: `Primary pool is ${ageDays.toFixed(1)} days old; LP depth may be transient.`,
        severity: 'high',
      });
    }
  }

  if (fdvUsd && totalTvlUsd > 0 && fdvUsd / totalTvlUsd > 50) {
    flags.push({
      code: 'FDV_OVERHANG',
      label: 'High FDV / TVL ratio',
      detail: `FDV is ${(fdvUsd / totalTvlUsd).toFixed(0)}x total onchain pool TVL.`,
      severity: 'medium',
    });
  }

  if (top.model === 'CLMM') {
    flags.push({
      code: 'CLMM_RANGE_RISK',
      label: 'Concentrated liquidity (CLMM)',
      detail: 'Effective exit depth is discounted 35% to reflect thin out-of-range ticks.',
      severity: 'medium',
    });
  }

  if (days > 7) {
    flags.push({
      code: 'VOLUME_DROUGHT',
      label: 'Multi-week exit horizon',
      detail: Number.isFinite(days)
        ? `Requires ${days.toFixed(1)} days at 10% of 24h volume.`
        : 'Zero 24h volume recorded across active pools.',
      severity: 'high',
    });
  }

  return flags;
}

export function analyzeHolding(h: HoldingInput, maxImpact = 0.02): AnalyzedHolding {
  const sortedPools = [...h.pools].sort((a, b) => b.tvlUsd - a.tvlUsd);
  const paperValueUsd = h.priceUsd && h.priceUsd > 0 ? h.amount * h.priceUsd : 0;
  const totalTvlUsd = sortedPools.reduce((acc, p) => acc + Math.max(0, p.tvlUsd), 0);
  const totalVol24hUsd = sortedPools.reduce((acc, p) => acc + Math.max(0, p.vol24hUsd), 0);
  const topPool = sortedPools[0];
  const fdvUsd = h.fdvUsd ?? topPool?.fdvUsd ?? null;

  if (!(h.priceUsd && h.priceUsd > 0) || !(totalTvlUsd > 0) || !topPool) {
    return {
      mint: h.mint,
      symbol: h.symbol,
      name: h.name || h.symbol,
      decimals: h.decimals,
      amount: h.amount,
      priceUsd: h.priceUsd,
      isNativeSol: Boolean(h.isNativeSol),
      paperValueUsd,
      totalTvlUsd,
      totalVol24hUsd,
      topPoolTvlUsd: topPool?.tvlUsd ?? 0,
      singlePoolProceedsUsd: null,
      splitProceedsUsd: null,
      splitGainUsd: 0,
      haircut: null,
      safeClipUsd: 0,
      daysToExit: Infinity,
      verdict: 'NO DATA',
      pools: sortedPools,
      allocations: [],
      tranchePlan: null,
      riskFlags: [],
      impactCurve: [],
    };
  }

  const singlePoolProceedsUsd = singlePoolProceeds(
    paperValueUsd,
    topPool.tvlUsd,
    topPool.model,
    topPool.feeRate || defaultPoolFee(topPool.dexId, topPool.model),
  );
  const { totalProceedsUsd: splitProceedsUsd, allocations } = solveMultiPoolSplit(
    paperValueUsd,
    sortedPools,
  );
  const splitGainUsd = Math.max(0, splitProceedsUsd - singlePoolProceedsUsd);
  const haircut = paperValueUsd > 0 ? Math.max(0, 1 - splitProceedsUsd / paperValueUsd) : 0;
  const safeClipUsd = sortedPools
    .slice(0, 5)
    .reduce((acc, p) => acc + safeClipSize(p.tvlUsd, p.model, maxImpact), 0);
  const days = daysToExit(paperValueUsd, totalVol24hUsd, ADV_PARTICIPATION_CAP);
  const verdict = classifyVerdict(haircut, days);
  const tranchePlan = buildTranchePlan(paperValueUsd, sortedPools, maxImpact);
  const riskFlags = computeRiskFlags(sortedPools, totalTvlUsd, days, fdvUsd);
  const impactCurve = buildImpactCurve(paperValueUsd, sortedPools);

  return {
    mint: h.mint,
    symbol: h.symbol,
    name: h.name || h.symbol,
    decimals: h.decimals,
    amount: h.amount,
    priceUsd: h.priceUsd,
    isNativeSol: Boolean(h.isNativeSol),
    paperValueUsd,
    totalTvlUsd,
    totalVol24hUsd,
    topPoolTvlUsd: topPool.tvlUsd,
    singlePoolProceedsUsd,
    splitProceedsUsd,
    splitGainUsd,
    haircut,
    safeClipUsd,
    daysToExit: days,
    verdict,
    pools: sortedPools,
    allocations,
    tranchePlan,
    riskFlags,
    impactCurve,
  };
}

export function analyzePortfolio(holdings: HoldingInput[]): PortfolioAuditResult {
  let paperTotalUsd = 0;
  let singlePoolTotalUsd = 0;
  let splitExitTotalUsd = 0;
  let safeCapacityTotalUsd = 0;
  let unknownCount = 0;

  const rows = holdings.map((h) => {
    const analyzed = analyzeHolding(h);
    if (analyzed.splitProceedsUsd === null || analyzed.singlePoolProceedsUsd === null) {
      unknownCount += 1;
    } else {
      paperTotalUsd += analyzed.paperValueUsd;
      singlePoolTotalUsd += analyzed.singlePoolProceedsUsd;
      splitExitTotalUsd += analyzed.splitProceedsUsd;
      safeCapacityTotalUsd += Math.min(analyzed.paperValueUsd, analyzed.safeClipUsd);
    }
    return analyzed;
  });

  rows.sort((a, b) => {
    const lossA = a.splitProceedsUsd !== null ? a.paperValueUsd - a.splitProceedsUsd : -1;
    const lossB = b.splitProceedsUsd !== null ? b.paperValueUsd - b.splitProceedsUsd : -1;
    return lossB - lossA;
  });

  return {
    rows,
    paperTotalUsd,
    singlePoolTotalUsd,
    splitExitTotalUsd,
    lostTotalUsd: Math.max(0, paperTotalUsd - splitExitTotalUsd),
    splitRecoveryUsd: Math.max(0, splitExitTotalUsd - singlePoolTotalUsd),
    safeCapacityTotalUsd,
    unknownCount,
  };
}
