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
