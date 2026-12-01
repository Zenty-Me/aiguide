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

export const TIER_PRICES = [20, 100, 200];

export interface CostInput {
  days: number;
  requestsPerDay: number;
  inputTokens: number;
  outputTokens: number;
  priceIn: number;
  priceOut: number;
  fx: number;
}

export type TierState = 'api-cheaper' | 'subscription-cheaper' | 'even';

export interface TierComparison {
  price: number;
  state: TierState;
  /** Absolute gap between the API bill and this subscription. */
  deltaUsd: number;
  /** Requests per month at which the API bill equals this plan; null when a request costs $0. */
  breakEvenRequests: number | null;
}

export interface CostEstimate {
  ok: boolean;
  /** Validation message when ok is false; empty otherwise. */
  error: string;
  monthlyRequests: number;
  tokensIn: number;
  tokensOut: number;
  usd: number;
  /** null when the fx rate is unusable; the USD result still renders. */
  cny: number | null;
  fxHint: string;
  perRequestUsd: number;
  tiers: TierComparison[];
}

/** Chrome allows 1e308; caps keep every intermediate finite and readable. */
const LIMITS = {
  days: [1, 31] as const,
  requests: [0, 100_000] as const,
  tokens: [0, 10_000_000] as const,
  price: [0, 100_000] as const,
  fx: [0, 1_000] as const,
};

const FX_HINT = '请填写大于 0 的汇率以换算人民币（当前只显示美元结果）';

const within = (value: number, [min, max]: readonly [number, number]) =>
  Number.isFinite(value) && value >= min && value <= max;

const emptyEstimate = (error: string): CostEstimate => ({
  ok: false,
  error,
  monthlyRequests: 0,
  tokensIn: 0,
  tokensOut: 0,
  usd: 0,
  cny: null,
  fxHint: FX_HINT,
  perRequestUsd: 0,
  tiers: TIER_PRICES.map((price) => ({
    price,
    state: 'even' as TierState,
    deltaUsd: 0,
    breakEvenRequests: null,
  })),
});

export function estimate(input: CostInput, tierPrices = TIER_PRICES): CostEstimate {
  if (!within(input.days, LIMITS.days)) return emptyEstimate('每月使用天数需在 1 到 31 天之间');
  if (!within(input.requestsPerDay, LIMITS.requests)) {
    return emptyEstimate('每日请求次数需在 0 到 100000 之间');
  }
  if (!within(input.inputTokens, LIMITS.tokens) || !within(input.outputTokens, LIMITS.tokens)) {
    return emptyEstimate('单次 token 数需在 0 到 1000 万之间');
  }
  if (!within(input.priceIn, LIMITS.price) || !within(input.priceOut, LIMITS.price)) {
    return emptyEstimate('token 单价需在 0 到 100000 美元之间');
  }

  const monthlyRequests = input.days * input.requestsPerDay;
  const tokensIn = monthlyRequests * input.inputTokens;
  const tokensOut = monthlyRequests * input.outputTokens;
  const usd = (tokensIn / 1e6) * input.priceIn + (tokensOut / 1e6) * input.priceOut;
  // Per-request cost depends on tokens and prices only, never on how often you run it.
  const perRequestUsd =
    (input.inputTokens / 1e6) * input.priceIn + (input.outputTokens / 1e6) * input.priceOut;

  if (
    !Number.isFinite(monthlyRequests) ||
    !Number.isFinite(tokensIn) ||
    !Number.isFinite(tokensOut) ||
    !Number.isFinite(usd) ||
    !Number.isFinite(perRequestUsd)
  ) {
    return emptyEstimate('当前输入超出可计算范围，请调低用量或单价');
  }

  const fxValid = within(input.fx, LIMITS.fx) && input.fx > 0;

  return {
    ok: true,
    error: '',
    monthlyRequests,
    tokensIn,
    tokensOut,
    usd,
    cny: fxValid ? usd * input.fx : null,
    fxHint: FX_HINT,
    perRequestUsd,
    tiers: tierPrices.map((price) => {
      const diff = usd - price;
      const state: TierState =
        Math.abs(diff) < 0.005 ? 'even' : diff < 0 ? 'api-cheaper' : 'subscription-cheaper';
      return {
        price,
        state,
        deltaUsd: Math.abs(diff),
        breakEvenRequests: perRequestUsd > 0 ? breakEvenRequests(price, perRequestUsd) : null,
      };
    }),
  };
}

/**
 * `Math.ceil(20 / 0.0002)` yields 100001 because of IEEE-754 rounding, so snap a
 * mathematically integral quotient before rounding up.
 */
function breakEvenRequests(planUsd: number, perRequestUsd: number): number {
  const raw = planUsd / perRequestUsd;
  const nearest = Math.round(raw);
  return Math.abs(raw - nearest) < 1e-9 ? nearest : Math.ceil(raw);
}

const integer = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

export const formatInt = (value: number): string =>
  Number.isFinite(value) ? integer.format(Math.round(value)) : '—';
export const formatUsd = (value: number): string => (Number.isFinite(value) ? `$${value.toFixed(2)}` : '—');
export const formatCny = (value: number): string => (Number.isFinite(value) ? `¥${value.toFixed(2)}` : '—');

/** Three-state verdict shared by the server-rendered HTML and the client script. */
export function describeTier(tier: TierComparison): string {
  if (tier.state === 'even') return `与 $${tier.price} 订阅基本持平`;
  if (tier.state === 'api-cheaper') {
    return `按量比 $${tier.price} 订阅约省 ${formatUsd(tier.deltaUsd)}`;
  }
  return `$${tier.price} 订阅比按量约省 ${formatUsd(tier.deltaUsd)}`;
}

export function describeBreakEven(tier: TierComparison): string {
  return tier.breakEvenRequests === null
    ? '当前单次费用为 $0，无有限盈亏平衡次数'
    : `盈亏点约 ${formatInt(tier.breakEvenRequests)} 次/月`;
}

export function describeBreakEvenLine(tier: TierComparison, monthlyRequests: number): string {
  return tier.breakEvenRequests === null
    ? describeBreakEven(tier)
    : `${describeBreakEven(tier)}，你当前 ${formatInt(monthlyRequests)} 次`;
}

/** Overall hint; same three-state test as the $20 tier card, so they never disagree. */
export function describeHint(usd: number): string {
  if (Math.abs(usd - 20) < 0.005) {
    return '当前 API 成本与 $20 参考档基本持平，接下来比较额度撞墙频率与超额后的真实时薪。';
  }
  if (usd < 20) {
    return '当前 API 成本低于 $20 参考档，先确认订阅额度是否够用，再决定要不要为便利性付差价。';
  }
  return '当前 API 成本已高于 $20 参考档，重点比较额度撞墙的频率和超额后的真实时薪。';
}