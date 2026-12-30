import rawCategories from './categories.json';

export interface CategoryInfo {
  slug: string;
  name: string;
  latin: string;
  blurb: string;
  description: string;
  /** What the reader should already be able to do before starting this topic. */
  prerequisites: string;
  /** Concrete capabilities this topic builds, not article summaries. */
  focus: string[];
  /** Longer introduction shown on the /categories/ index. */
  overview?: string;
  /** Article id that best represents this topic. */
  representative?: string;
  /** Suggested reading order with a one-line reason per step. */
  readingOrder?: { id: string; note: string }[];
  /** Recurring misunderstandings, rendered as visible FAQ + FAQPage JSON-LD. */
  faqs?: { q: string; a: string }[];
}

export const CATEGORIES: CategoryInfo[] = rawCategories;

if (CATEGORIES.length === 0) {
  throw new Error('src/data/categories.json must define at least one category');
}

export const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug) as [string, ...string[]];

export type CategorySlug = string;

const map = new Map<string, CategoryInfo>(CATEGORIES.map((c) => [c.slug, c]));

export function getCategory(slug: string): CategoryInfo | undefined {
  return map.get(slug);
}

export function categoryName(slug: string): string {
  return map.get(slug)?.name ?? slug;
}

export function categoryHref(slug: string): string {
  return `/categories/${slug}/`;
}
