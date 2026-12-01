/** Shared by the /tools/cost-calculator/ page and its progressive-enhancement script. */

export interface ModelPreset {
  id: string;
  label: string;
  /** USD per 1M input tokens. */
  priceIn: number;
  /** USD per 1M output tokens. */
  priceOut: number;
}

/**
 * Round reference prices, not a quote: the page tells readers to confirm on the
 * vendor's pricing page. Values only seed the editable inputs.
 */
export const MODEL_PRESETS: ModelPreset[] = [
  { id: 'daily', label: '日常主力模型（参考 $1.25 / $10 每百万 token）', priceIn: 1.25, priceOut: 10 },
  { id: 'light', label: '轻量快速模型（参考 $0.25 / $2 每百万 token）', priceIn: 0.25, priceOut: 2 },
  { id: 'heavy', label: '重度推理模型（参考 $15 / $75 每百万 token）', priceIn: 15, priceOut: 75 },
];

export const CALC_DEFAULTS = {
  days: 22,
  requestsPerDay: 30,
  inputTokens: 6000,
  outputTokens: 1500,
  preset: 'daily',
  fx: 7.2,
};

export interface CostInput {
  days: number;
  requestsPerDay: number;
  inputTokens: number;
  outputTokens: number;
  priceIn: number;
  priceOut: number;
  fx: number;
}

export interface TierComparison {
  price: number;
  apiCheaper: boolean;
  deltaUsd: number;
  /** Requests per month at which the API bill equals this subscription. */
  breakEvenRequests: number;
}

export interface CostEstimate {
  monthlyRequests: number;
  tokensIn: number;
  tokensOut: number;
  usd: number;
  cny: number;
  perRequestUsd: number;
  tiers: TierComparison[];
}

const nonNegative = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

export function estimate(input: CostInput, tierPrices = [20, 100, 200]): CostEstimate {
  const monthlyRequests = nonNegative(input.days) * nonNegative(input.requestsPerDay);
  const tokensIn = monthlyRequests * nonNegative(input.inputTokens);
  const tokensOut = monthlyRequests * nonNegative(input.outputTokens);
  const usd =
    (tokensIn / 1e6) * nonNegative(input.priceIn) + (tokensOut / 1e6) * nonNegative(input.priceOut);
  const perRequestUsd = monthlyRequests > 0 ? usd / monthlyRequests : 0;

  return {
    monthlyRequests,
    tokensIn,
    tokensOut,
    usd,
    cny: usd * nonNegative(input.fx),
    perRequestUsd,
    tiers: tierPrices.map((price) => ({
      price,
      apiCheaper: usd < price,
      deltaUsd: Math.abs(price - usd),
      breakEvenRequests: perRequestUsd > 0 ? Math.floor(price / perRequestUsd) : 0,
    })),
  };
}

const integer = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

export const formatInt = (value: number): string => integer.format(Math.round(value));
export const formatUsd = (value: number): string => `$${value.toFixed(2)}`;
export const formatCny = (value: number): string => `¥${value.toFixed(2)}`;