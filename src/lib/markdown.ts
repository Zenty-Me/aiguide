/**
 * Markdown → plain text for the search index. Kept free of `astro:content`
 * imports so tests can exercise it directly under Node.
 */

/**
 * A GFM table divider row: `| --- |`, `| --- | --- |`, `--- | ---`. A bare
 * `---` is a horizontal rule, so it must not match.
 */
export const TABLE_SEPARATOR =
  /^\s*(?:\|\s*:?-{3,}:?\s*\|(?:\s*:?-{3,}:?\s*\|?)*|:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+\s*\|?)\s*$/;

/** Drop table divider rows (`| --- | --- |`) but leave fenced code untouched. */
export function stripTableSeparators(markdown: string): string {
  let inFence = false;
  return markdown
    .split('\n')
    .map((line) => {
      if (/^\s{0,3}(?:```|~~~)/.test(line)) inFence = !inFence;
      return !inFence && TABLE_SEPARATOR.test(line) ? '' : line;
    })
    .join('\n');
}

/** Flatten Markdown to searchable plain text (code kept, syntax removed). */
export function markdownToText(markdown: string): string {
  return stripTableSeparators(markdown)
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}[-*+]\s+/gm, '')
    .replace(/^\s{0,3}\d+\.\s+/gm, '')
    .replace(/[*_~]{1,3}/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}