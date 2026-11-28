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
