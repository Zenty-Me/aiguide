/**
 * Markdown → plain text for the search index. Kept free of `astro:content`
 * imports so tests can exercise it directly under Node.
 */

type Fence = { char: '`' | '~'; length: number };

const OPEN_FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/**
 * CommonMark opening fence, or null. A backtick fence's info string may not
 * contain a backtick, so an inline ```` ```foo``` ```` never opens a fence.
 */
export function openFence(line: string): Fence | null {
  const match = OPEN_FENCE.exec(line);
  if (!match) return null;
  const [, , run, info] = match;
  if (run[0] === '`' && info.includes('`')) return null;
  return { char: run[0] as Fence['char'], length: run.length };
}

/** Fence syntax on its own line: an opener, or a bare ``` / `~~~` run. */
function isFenceLine(line: string): boolean {
  return openFence(line) !== null || CLOSE_FENCE.test(line);
}

/**
 * Source lines tagged with whether they sit inside a fenced code block. Fence
 * boundary lines are tagged too: they are syntax, never content. Splitting on
 * `\r?\n` keeps every line CR-free for the `$`-anchored patterns below.
 */
export function fenceLines(markdown: string): { line: string; fenced: boolean }[] {
  let fence: Fence | null = null;
  return markdown.split(/\r?\n/).map((line) => {
    if (fence) {
      const close = CLOSE_FENCE.exec(line);
      // Only the same character, at least as long, closes the block: a ``` line
      // inside a ~~~~ fence is content, not the end of the fence.
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = null;
      return { line, fenced: true };
    }
    const open = openFence(line);
    if (open) fence = open;
    return { line, fenced: open !== null };
  });
}

/**
 * Split a GFM table row into cells. `\|` is literal and only one leading and
 * trailing `|` are optional. Four-space indentation is code, not a row.
 */
function tableCells(line: string): string[] {
  if (!/^ {0,3}\S/.test(line)) return [];
  const parts: string[] = [];
  let cell = '';
  let escaped = false;
  for (const char of line) {
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === '|') {
      parts.push(cell);
      cell = '';
      continue;
    }
    cell += char;
  }
  parts.push(cell);
  if (parts.length > 1 && !parts[0].trim()) parts.shift();
  if (parts.length > 1 && !parts[parts.length - 1].trim()) parts.pop();
  return parts;
}

const DELIMITER_CELL = /^\s*:?-+:?\s*$/;
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const BLOCK_START = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-+*](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$))/;
const HTML_BLOCK_START =
  /^ {0,3}<(?:script|pre|style|textarea|\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)\b|!--|\?|!\[CDATA\[|!)/i;

/** A line that can open or continue a paragraph, so a table can start there. */
function isParagraphLine(line: string): boolean {
  if (!/^ {0,3}\S/.test(line)) return false;
  if (isFenceLine(line) || THEMATIC_BREAK.test(line) || BLOCK_START.test(line)) return false;
  if (HTML_BLOCK_START.test(line)) return false;
  // A link reference definition is not paragraph text.
  if (/^ {0,3}\[[^\]]+\]:/.test(line)) return false;
  return true;
}

/**
 * True when `line` is a GFM delimiter row for `prevLine`: same cell count, and
 * a pipe-free delimiter needs an alignment colon (`---` alone is a Setext
 * underline or a thematic break, never a table).
 */
export function isGfmTableDelimiter(line: string, prevLine?: string): boolean {
  const cells = tableCells(line);
  if (!cells.length || !cells.every((cell) => DELIMITER_CELL.test(cell))) return false;
  if (cells.length === 1 && !line.includes('|') && !cells[0].includes(':')) return false;
  return (
    prevLine !== undefined && isParagraphLine(prevLine) && tableCells(prevLine).length === cells.length
  );
}

/** Drop table delimiter rows (`| --- | --- |`) outside fenced code. */
export function stripTableSeparators(markdown: string): string {
  let prev = '';
  return fenceLines(markdown)
    .map(({ line, fenced }) => {
      if (fenced) {
        prev = '';
        return line;
      }
      const separator = isGfmTableDelimiter(line, prev);
      prev = line.trim() ? line : '';
      return separator ? '' : line;
    })
    .join('\n');
}

/** Flatten Markdown to searchable plain text (code kept, syntax removed). */
export function markdownToText(markdown: string): string {
  return stripTableSeparators(markdown)
    .split('\n')
    .filter((line) => !isFenceLine(line))
    .join('\n')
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