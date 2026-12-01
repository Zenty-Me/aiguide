// Shared frontmatter readers for the build script and the smoke tests.
//
// Pages CMS serialises frontmatter as real YAML (folded blocks, escaped quotes,
// inline arrays), so parse it with `yaml` instead of matching lines by regex.
import { parse } from 'yaml';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const SLUG_FILENAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/** Fields between the leading `---` fences; `{}` when the file has none. */
export function readFrontmatter(source) {
  const block = source.match(FRONTMATTER);
  if (!block) return {};
  return parse(block[1]) ?? {};
}

/**
 * The filename becomes the URL slug, so a Chinese or spaced name ships an
 * unreadable link. Fail with the concrete fix instead of publishing it.
 */
export function assertValidSlugFilename(file, dirLabel) {
  if (SLUG_FILENAME.test(file)) return;
  const cleaned = file
    .replace(/\.md$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const example = SLUG_FILENAME.test(`${cleaned}.md`) ? cleaned : 'codex-tips';
  throw new Error(
    `${dirLabel}/${file}：文件名不合法。请改用英文小写和短横线，例如 ${example}.md（不要用中文、空格或大写字母）。`,
  );
}