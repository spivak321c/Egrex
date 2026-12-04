export type PoolModelType = 'AMM' | 'CLMM';

export type Verdict = 'LIQUID' | 'THIN' | 'ILLIQUID' | 'NO DATA';

export type RiskSeverity = 'high' | 'medium';

export interface RiskFlag {
  code:
    | 'SINGLE_POOL_TRAP'
    | 'SELL_FLOW_IMBALANCE'
    | 'YOUNG_POOL'
    | 'FDV_OVERHANG'
    | 'CLMM_RANGE_RISK'
    | 'VOLUME_DROUGHT';
  label: string;
  detail: string;
  severity: RiskSeverity;
}

export interface PoolSnapshot {
  address: string;
  name: string;
  dexId: string;
  model: PoolModelType;
  tvlUsd: number;
  vol24hUsd: number;
  feeRate: number;
  buys24h: number;
  sells24h: number;
  priceChange24h: number;
  fdvUsd: number | null;
  poolCreatedAt: string | null;
}

export interface HoldingInput {
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  amount: number;
  priceUsd: number | null;
  isNativeSol?: boolean;
  pools: PoolSnapshot[];
  fdvUsd?: number | null;
}

export interface PoolAllocation {
  poolAddress: string;
  dexId: string;
  poolName: string;
  model: PoolModelType;
  sellUsd: number;
  sharePct: number;
  proceedsUsd: number;
  impactPct: number;
}

export interface TranchePlan {
  clips: number;
  clipUsd: number;
  intervalHours: number;
  totalHours: number;
  estimatedProceedsUsd: number;
  estimatedHaircutPct: number;
}

export interface ImpactCurvePoint {
  sellUsd: number;
  singlePoolImpactPct: number;
  splitRouteImpactPct: number;
}

export interface AnalyzedHolding {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  amount: number;
  priceUsd: number | null;
  isNativeSol: boolean;
  paperValueUsd: number;
  totalTvlUsd: number;
  totalVol24hUsd: number;
  topPoolTvlUsd: number;
  singlePoolProceedsUsd: number | null;
  splitProceedsUsd: number | null;
  splitGainUsd: number;
  haircut: number | null;
  safeClipUsd: number;
  daysToExit: number;
  verdict: Verdict;
  pools: PoolSnapshot[];
  allocations: PoolAllocation[];
  tranchePlan: TranchePlan | null;
  riskFlags: RiskFlag[];
  impactCurve: ImpactCurvePoint[];
}

export interface PortfolioAuditResult {
  rows: AnalyzedHolding[];
  paperTotalUsd: number;
  singlePoolTotalUsd: number;
  splitExitTotalUsd: number;
  lostTotalUsd: number;
  splitRecoveryUsd: number;
  safeCapacityTotalUsd: number;
  unknownCount: number;
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface PoolTrade {
  txHash: string;
  timestamp: string;
  kind: 'buy' | 'sell';
  volumeUsd: number;
  priceUsd: number;
}

export interface TrendingDepthItem {
  mint: string;
  symbol: string;
  name: string;
  poolAddress: string;
  dexId: string;
  model: PoolModelType;
  priceUsd: number;
  tvlUsd: number;
  vol24hUsd: number;
  fdvUsd: number | null;
  buys24h: number;
  sells24h: number;
  priceChange24h: number;
  slippage10kPct: number;
  safeClipUsd: number;
  tvlToFdvRatio: number | null;
  verdict: Verdict;
}

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: string;
  slippageBps?: number;
  priceImpactPct?: string;
  priceImpact?: number;
  transaction?: string | null;
  requestId?: string;
  lastValidBlockHeight?: string;
  transactionVersion?: number;
  router?: string;
  errorCode?: number;
  errorMessage?: string;
  routePlan?: Array<{
    swapInfo?: {
      ammKey?: string;
      label?: string;
      inputMint?: string;
      outputMint?: string;
      inAmount?: string;
      outAmount?: string;
    };
    percent?: number;
    bps?: number;
    usdValue?: number;
  }>;
}
