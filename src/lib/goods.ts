/**
 * Whitelist and UTM helpers for the goods.subkit.cc static reference pages.
 * Kept dependency-free so tests can import this file directly under Node.
 */

const GOODS_ORIGIN = 'https://goods.subkit.cc';
/** `/` or one flat static page such as `/chatgpt-plus.html`. */
const STATIC_PAGE = /^\/(?:[a-z0-9][a-z0-9_-]*\.html)?$/i;
const CONTROL_BACKSLASH_OR_SPACE = /[\u0000-\u001f\u007f\\\s]/;
/** Dot segments are normalised away by URL parsing, so judge them on the decoded path. */
const DOT_SEGMENT = /(?:^|\/)\.{1,2}(?:\/|$)/;

export interface GoodsLinkOptions {
  appendUtm: boolean;
  utmSource: string;
  utmMedium: string;
}

/** Only https://goods.subkit.cc static pages may be linked from guide pages. */
export function isAllowedGoodsUrl(rawUrl: string): boolean {
  const raw = rawUrl.trim();
  // Query strings may legitimately contain dots and percent escapes; only the
  // raw URL's transport characters are checked here.
  if (!raw || CONTROL_BACKSLASH_OR_SPACE.test(raw)) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.origin !== GOODS_ORIGIN) return false;
  if (url.username || url.password) return false;
  // Judge dot segments on the raw path only: URL normalises them away, and query
  // values such as `?range=1..5` or `?model=gpt%2E5` are legitimate.
  const rawPath = raw.replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0];
  if (DOT_SEGMENT.test(rawPath) || /%2e/i.test(rawPath)) return false;
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  if (CONTROL_BACKSLASH_OR_SPACE.test(pathname) || DOT_SEGMENT.test(pathname)) return false;
  return STATIC_PAGE.test(pathname);
}

/** Add campaign params while preserving any existing query params and hash. */
export function buildOutboundHref(rawUrl: string, slug: string, options: GoodsLinkOptions): string {
  const raw = rawUrl.trim();
  if (!raw) return '';
  if (!options.appendUtm) return raw;
  try {
    const target = new URL(raw);
    if (options.utmSource) target.searchParams.set('utm_source', options.utmSource);
    if (options.utmMedium) target.searchParams.set('utm_medium', options.utmMedium);
    if (slug) target.searchParams.set('utm_campaign', slug);
    return target.toString();
  } catch {
    return raw;
  }
}