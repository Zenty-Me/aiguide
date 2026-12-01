import siteData from './data/site.json';

export interface ShopConfig {
  enabled: boolean;
  url: string;
  label: string;
  appendUtm: boolean;
  utmSource: string;
  utmMedium: string;
  articleTitle: string;
  articleBody: string;
  guideTitle: string;
  guideBody: string;
  catalogUrl?: string;
  catalogLabel?: string;
  /** Per-guide static reference page on goods.subkit.cc, keyed by guide slug. */
  guideCatalogMap?: Record<string, { url: string; label: string }>;
}

export const SITE = {
  name: siteData.name,
  shortName: siteData.shortName,
  title: siteData.title,
  description: siteData.description,
  url: siteData.url,
  locale: siteData.locale,
  author: siteData.author,
  ogImage: siteData.ogImage,
} as const;

export const SHOP: ShopConfig = siteData.shop;

/** Build an outbound URL while preserving any existing query params (such as `from`). */
function buildOutboundHref(rawUrl: string, slug: string): string {
  const raw = rawUrl.trim();
  if (!raw) return '';
  if (!SHOP.appendUtm) return raw;
  try {
    const target = new URL(raw);
    if (SHOP.utmSource) target.searchParams.set('utm_source', SHOP.utmSource);
    if (SHOP.utmMedium) target.searchParams.set('utm_medium', SHOP.utmMedium);
    if (slug) target.searchParams.set('utm_campaign', slug);
    return target.toString();
  } catch {
    return raw;
  }
}

export function buildShopHref(slug: string): string {
  return buildOutboundHref(SHOP.url, slug);
}

/** Catalog page on the store site: same UTM contract as the shop CTA. */
export function buildCatalogHref(slug: string): string {
  return buildOutboundHref(SHOP.catalogUrl ?? '', slug);
}

/** Only the static goods host may be linked from guide pages. */
export function isAllowedGoodsUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && url.hostname === 'goods.subkit.cc';
  } catch {
    return false;
  }
}

/**
 * Static price/protection page for one guide. Returns null when the guide has no
 * entry or the configured URL leaves the goods.subkit.cc whitelist, so the
 * component never renders an unvetted outbound link.
 */
export function buildGuideCatalogLink(slug: string): { href: string; label: string } | null {
  const entry = SHOP.guideCatalogMap?.[slug];
  if (!entry || !isAllowedGoodsUrl(entry.url)) return null;
  return { href: buildOutboundHref(entry.url, slug), label: entry.label };
}
