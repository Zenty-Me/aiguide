// Static-output smoke tests: routes, links, fragments, metadata, feeds, search index.
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { assertValidSlugFilename, readFrontmatter } from '../scripts/frontmatter.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const siteConfig = JSON.parse(await readFile(join(root, 'src/data/site.json'), 'utf8'));
const categoriesConfig = JSON.parse(await readFile(join(root, 'src/data/categories.json'), 'utf8'));
const pathsConfig = JSON.parse(await readFile(join(root, 'src/data/paths.json'), 'utf8'));
const SITE = siteConfig.url.replace(/\/$/, '');

const ARTICLE_IDS = (await readdir(join(root, 'src/content/articles')))
  .filter((file) => file.endsWith('.md'))
  .map((file) => file.slice(0, -3))
  .sort();

const GUIDE_SLUGS = (await readdir(join(root, 'src/content/guides')))
  .filter((file) => file.endsWith('.md'))
  .map((file) => file.slice(0, -3))
  .sort();

let failures = 0;
let checks = 0;

function check(condition, message, detail = '') {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.error(`FAIL  ${message}${detail ? `\n      ${detail}` : ''}`);
  }
}

check(ARTICLE_IDS.length >= 36, `expected at least 36 source articles, found ${ARTICLE_IDS.length}`);
check(GUIDE_SLUGS.length >= 3, `expected at least 3 start guides, found ${GUIDE_SLUGS.length}`);

function checkDate(file, label, value, required) {
  if (value === undefined || value === null || value === '') {
    check(!required, `${file}: missing ${label}`);
    return false;
  }
  const iso = `${value}T00:00:00Z`;
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(String(value)) &&
    !Number.isNaN(Date.parse(iso)) &&
    new Date(iso).toISOString().startsWith(String(value));
  check(valid, `${file}: ${label} is not a real date (${value})`);
  return valid;
}

// Frontmatter is real YAML: Pages CMS writes folded blocks, escaped quotes and inline arrays.
const sourceDates = new Map();
const articleFrontmatter = new Map();
const guideFrontmatter = new Map();

for (const id of ARTICLE_IDS) {
  const file = `src/content/articles/${id}.md`;
  try {
    assertValidSlugFilename(`${id}.md`, 'src/content/articles');
  } catch (error) {
    check(false, error.message);
  }
  const fields = readFrontmatter(await readFile(join(root, file), 'utf8'));
  articleFrontmatter.set(id, fields);
  const publishedOk = checkDate(file, 'publishedAt', fields.publishedAt, true);
  const updatedOk = checkDate(file, 'updatedAt', fields.updatedAt, false);
  if (publishedOk && updatedOk) {
    check(String(fields.updatedAt) >= String(fields.publishedAt), `${file}: updatedAt 早于 publishedAt`);
  }
  sourceDates.set(id, String(fields.updatedAt ?? fields.publishedAt ?? ''));
}

for (const slug of GUIDE_SLUGS) {
  const file = `src/content/guides/${slug}.md`;
  try {
    assertValidSlugFilename(`${slug}.md`, 'src/content/guides');
  } catch (error) {
    check(false, error.message);
  }
  const fields = readFrontmatter(await readFile(join(root, file), 'utf8'));
  guideFrontmatter.set(slug, fields);
  checkDate(file, 'updatedAt', fields.updatedAt, true);
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

function decode(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function meta(html, attr, name) {
  const pattern = new RegExp(`<meta[^>]*${attr}="${name}"[^>]*content="([^"]*)"`, 'i');
  return decode(html.match(pattern)?.[1] ?? '');
}

function ids(html) {
  const found = new Set();
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) found.add(decode(match[1]));
  for (const match of html.matchAll(/<a[^>]*\sname="([^"]+)"/g)) found.add(decode(match[1]));
  return found;
}

function jsonLdOf(html) {
  const blocks = [];
  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      blocks.push(JSON.parse(match[1]));
    } catch {
      blocks.push({});
    }
  }
  return blocks;
}

/** FAQPage must mirror frontmatter exactly, and must not appear when faq is empty. */
function checkFaq(route, html, fields) {
  const faq = Array.isArray(fields.faq) ? fields.faq : [];
  const block = jsonLdOf(html).find((entry) => entry['@type'] === 'FAQPage');
  if (faq.length === 0) {
    check(!block, `${route}: 未配置 faq 时不应输出 FAQPage 结构化数据`);
    return;
  }
  check(Boolean(block), `${route}: 配置了 ${faq.length} 条 faq，但缺少 FAQPage 结构化数据`);
  if (!block) return;
  const entities = block.mainEntity ?? [];
  check(
    entities.length === faq.length,
    `${route}: FAQPage mainEntity 应为 ${faq.length} 条，实际 ${entities.length} 条`,
  );
  faq.forEach((item, index) => {
    check(entities[index]?.name === item.q, `${route}: FAQPage 第 ${index + 1} 条 name 与 frontmatter 不一致`);
    check(
      entities[index]?.acceptedAnswer?.text === item.a,
      `${route}: FAQPage 第 ${index + 1} 条 acceptedAnswer.text 与 frontmatter 不一致`,
    );
  });
}

const files = await walk(dist);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const htmlByPath = new Map();
for (const file of htmlFiles) {
  htmlByPath.set(file.slice(dist.length).replace(/\\/g, '/'), await readFile(file, 'utf8'));
}

function routeFor(urlPath) {
  const clean = urlPath.split('#')[0].split('?')[0];
  if (clean.endsWith('/')) return `${clean}index.html`;
  if (/\.[a-z0-9]+$/i.test(clean)) return clean;
  return `${clean}/index.html`;
}

function localTarget(href, fromRoute) {
  if (!href) return null;
  if (href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return null;
  if (href.startsWith('#')) return { route: fromRoute, hash: href.slice(1) };
  let url;
  try {
    url = new URL(href, SITE + fromRoute.replace(/index\.html$/, ''));
  } catch {
    return { invalid: href };
  }
  if (url.origin !== SITE) return null;
  return { route: routeFor(url.pathname), hash: url.hash.slice(1) };
}

// --- expected routes ---------------------------------------------------------
const expectedRoutes = [
  '/index.html',
  '/404.html',
  '/about/index.html',
  '/changelog/index.html',
  '/paths/index.html',
  '/categories/index.html',
  '/articles/index.html',
  '/search/index.html',
  '/rss.xml',
  '/robots.txt',
  '/search-index.json',
  '/llms.txt',
  '/sitemap-index.xml',
  '/favicon.svg',
  '/og-default.png',
  '/start/index.html',
  '/tools/cost-calculator/index.html',
  ...GUIDE_SLUGS.map((slug) => `/start/${slug}/index.html`),
  ...categoriesConfig.map((category) => `/categories/${category.slug}/index.html`),
  ...ARTICLE_IDS.map((id) => `/articles/${id}/index.html`),
];
for (const route of expectedRoutes) {
  check(existsSync(join(dist, route)), `missing build output ${route}`);
}

// --- llms.txt ----------------------------------------------------------------
const llmsTxt = await readFile(join(dist, 'llms.txt'), 'utf8');
check(llmsTxt.length > 800, `llms.txt looks empty (${llmsTxt.length} chars)`);
check(llmsTxt.startsWith(`# ${siteConfig.name}\n`), 'llms.txt must open with the site heading');
const llmsPreamble = llmsTxt.split(/\n## /)[0];
check(llmsPreamble.includes(`> ${siteConfig.description}`), 'llms.txt: description missing from the blockquote');
check(llmsPreamble.includes(`${SITE}/about/#author`), 'llms.txt missing author entity in the blockquote');
check(llmsPreamble.includes(SITE), 'llms.txt missing canonical site url');

// Resource lines follow the llms.txt convention: `- [title](absolute url): note`.
const llmsLinks = new Map();
for (const line of llmsTxt.split('\n')) {
  const match = line.trim().match(/^- \[([^\]]+)\]\((https?:\/\/[^)\s]+)\)(?::\s*(.+))?$/);
  if (match) llmsLinks.set(match[2], { title: match[1], note: match[3] ?? '' });
}
const llmsResourceLines = llmsTxt.split('\n').filter((line) => /^[-*] /.test(line.trim()));
check(
  llmsResourceLines.length === llmsLinks.size,
  `llms.txt: ${llmsResourceLines.length - llmsLinks.size} resource line(s) are not \`- [title](url)\` links`,
  llmsResourceLines.find((line) => !/^- \[[^\]]+\]\(https?:/.test(line.trim())),
);
for (const path of ['/', '/paths/', '/categories/', '/start/', '/tools/cost-calculator/', '/rss.xml']) {
  check(llmsLinks.has(`${SITE}${path}`), `llms.txt missing core entry ${path} as a markdown link`);
}
for (const category of categoriesConfig) {
  check(
    llmsLinks.has(`${SITE}/categories/${category.slug}/`),
    `llms.txt missing category ${category.slug} as a markdown link`,
  );
}
for (const slug of GUIDE_SLUGS) {
  check(llmsLinks.has(`${SITE}/start/${slug}/`), `llms.txt missing guide ${slug} as a markdown link`);
}
for (const id of ARTICLE_IDS) {
  check(llmsLinks.has(`${SITE}/articles/${id}/`), `llms.txt missing article ${id} as a markdown link`);
}

// --- article content contract ------------------------------------------------
for (const id of ARTICLE_IDS) {
  const route = `/articles/${id}/index.html`;
  const html = htmlByPath.get(route);
  if (!html) continue;
  check(/<h1[^>]*>/.test(html), `${route}: missing h1`);
  check((html.match(/<h1[^>]*>/g) ?? []).length === 1, `${route}: expected exactly one h1`);
  check(/application\/ld\+json/.test(html), `${route}: missing JSON-LD`);
  check(
    new RegExp(`property="og:image" content="${SITE}/og/articles/${id}\\.png"`).test(html),
    `${route}: og:image not the per-article card`,
  );
  check(existsSync(join(dist, 'og/articles', `${id}.png`)), `${route}: missing og card on disk`);
  checkFaq(route, html, articleFrontmatter.get(id) ?? {});
}

// --- start guide contract ----------------------------------------------------
for (const slug of GUIDE_SLUGS) {
  const route = `/start/${slug}/index.html`;
  const html = htmlByPath.get(route);
  if (!html) continue;
  check(/<h1[^>]*>/.test(html), `${route}: missing h1`);
  check((html.match(/<h1[^>]*>/g) ?? []).length === 1, `${route}: expected exactly one h1`);
  checkFaq(route, html, guideFrontmatter.get(slug) ?? {});
  check(
    new RegExp(`property="og:image" content="${SITE}/og/guides/${slug}\\.png"`).test(html),
    `${route}: og:image not the per-guide card`,
  );
  check(existsSync(join(dist, 'og/guides', `${slug}.png`)), `${route}: missing og card on disk`);
  const relatedBlock = html.match(/<section class="related"[\s\S]*?<\/section>/)?.[0] ?? '';
  const relatedLinks = [...relatedBlock.matchAll(/href="\/articles\/([^/"]+)\//g)].map((m) => m[1]);
  check(relatedLinks.length >= 2, `${route}: expected at least 2 related tutorial links`);
  check(relatedLinks.every((id) => ARTICLE_IDS.includes(id)), `${route}: related tutorial link targets unknown article`);
}

// --- per-page metadata, links, fragments ------------------------------------
const indexableTitles = new Map();
const indexableDescriptions = new Map();
const addUnique = (map, value, route) => {
  map.set(value, [...(map.get(value) ?? []), route]);
};

for (const [route, html] of htmlByPath) {
  const is404 = route === '/404.html';
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '');
  const description = meta(html, 'name', 'description');
  const canonical = decode(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '');
  const noindex = /name="robots" content="noindex/.test(html);

  check(title.length > 0, `${route}: empty title`);
  check(description.length >= 20, `${route}: description too short (${description.length})`);

  if (noindex) {
    check(canonical === '' || canonical.startsWith(SITE), `${route}: canonical not absolute (${canonical})`);
  } else {
    check(canonical.startsWith(SITE), `${route}: canonical not absolute (${canonical})`);
    const expectedCanonical = SITE + route.replace(/index\.html$/, '');
    check(canonical === expectedCanonical, `${route}: canonical mismatch`, `got ${canonical}, want ${expectedCanonical}`);
  }

  check(/property="og:title"/.test(html), `${route}: missing og:title`);
  check(/name="twitter:card"/.test(html), `${route}: missing twitter card`);
  check(/rel="alternate" type="application\/rss\+xml"/.test(html), `${route}: missing RSS alternate`);

  if (is404 || route === '/search/index.html') {
    check(noindex, `${route}: must be noindex`);
    check(/name="robots" content="noindex, follow"/.test(html), `${route}: noindex should keep follow`);
  } else {
    check(/name="robots" content="index, follow/.test(html), `${route}: robots should allow indexing`);
    addUnique(indexableTitles, title, route);
    addUnique(indexableDescriptions, description, route);
  }

  const pageIds = ids(html);
  for (const match of html.matchAll(/<a\b[^>]*href="([^"]*)"/g)) {
    const href = decode(match[1]);
    const target = localTarget(href, route);
    if (!target || target.invalid) {
      check(!target?.invalid, `${route}: malformed link ${href}`);
      continue;
    }
    const targetHtml = htmlByPath.get(target.route);
    check(Boolean(targetHtml || existsSync(join(dist, target.route))), `${route}: broken link ${href}`);
    if (target.hash && targetHtml) {
      const targetIds = target.route === route ? pageIds : ids(targetHtml);
      check(
        targetIds.has(decodeURIComponent(target.hash)),
        `${route}: missing fragment #${target.hash} in ${target.route}`,
      );
    }
  }

  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(match[1]);
      check(parsed && typeof parsed === 'object', `${route}: empty JSON-LD`);
    } catch (error) {
      check(false, `${route}: invalid JSON-LD`, String(error));
    }
  }

  check(!/astro-island/.test(html), `${route}: unexpected hydrated island`);
  check(!/localhost:\d+/.test(html), `${route}: leaked localhost URL`);
}

// --- SEO titles and descriptions --------------------------------------------
for (const [title, routes] of indexableTitles) {
  check(routes.length === 1, `duplicate indexable title "${title}"`, routes.join(', '));
}
for (const [description, routes] of indexableDescriptions) {
  check(routes.length === 1, `duplicate indexable description`, `${routes.join(', ')}: ${description.slice(0, 60)}…`);
}

// --- search index ------------------------------------------------------------
const { fenceLines, isGfmTableDelimiter, markdownToText, openFence, stripTableSeparators } =
  await import('../src/lib/markdown.ts');
/** `body` exactly as Astro parses it: everything after the leading frontmatter block. */
const stripFrontmatter = (source) =>
  source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
const searchIndex = JSON.parse(await readFile(join(dist, 'search-index.json'), 'utf8'));
check(Array.isArray(searchIndex), 'search-index.json is not an array');
const expectedDocCount = ARTICLE_IDS.length + GUIDE_SLUGS.length;
check(
  searchIndex.length === expectedDocCount,
  `search index has ${searchIndex.length} docs, expected ${expectedDocCount} (articles + start guides)`,
);
const articleDocs = searchIndex.filter((doc) => !String(doc.id).startsWith('guide-'));
const guideDocs = searchIndex.filter((doc) => String(doc.id).startsWith('guide-'));
check(
  articleDocs.length === ARTICLE_IDS.length,
  `search index has ${articleDocs.length} article docs, expected ${ARTICLE_IDS.length}`,
);
check(
  guideDocs.length === GUIDE_SLUGS.length,
  `search index has ${guideDocs.length} guide docs, expected ${GUIDE_SLUGS.length}`,
);
const indexedIds = new Set(articleDocs.map((doc) => doc.id));
for (const id of ARTICLE_IDS) check(indexedIds.has(id), `search index missing ${id}`);
check(indexedIds.size === ARTICLE_IDS.length, `search index has ${indexedIds.size} unique article ids, expected ${ARTICLE_IDS.length}`);
const guideSlugsInIndex = guideDocs.map((doc) => doc.id.slice('guide-'.length));
check(new Set(guideSlugsInIndex).size === GUIDE_SLUGS.length, 'search index has duplicate guide docs');
for (const slug of GUIDE_SLUGS) {
  check(guideSlugsInIndex.includes(slug), `search index missing start guide ${slug}`);
}
// Guides must be filterable as one group and render without undefined labels.
for (const doc of guideDocs) {
  const slug = doc.id.slice('guide-'.length);
  check(GUIDE_SLUGS.includes(slug), `search index has unknown guide ${doc.id}`);
  check(doc.url === `/start/${slug}/`, `search doc ${doc.id}: bad url ${doc.url}`);
  check(doc.category === 'start', `search doc ${doc.id}: category should be start`);
  check(doc.categoryName === '起步', `search doc ${doc.id}: categoryName should be 起步`);
  check(doc.difficulty === '起步指南', `search doc ${doc.id}: difficulty should be 起步指南`);
  check(
    Array.isArray(doc.tags) && doc.tags.includes('起步'),
    `search doc ${doc.id}: missing 起步 tag`,
  );
}
// Fenced code is indexed on purpose (users search for commands), so runs like `###`
// inside a shell `echo "### …"` are content, not residue. Assert Markdown syntax
// that cannot survive as code text instead of banning `#`, `*` and backtick runs.
const markdownResidue = [
  ['code fence', /```/],
  ['link or image syntax', /!?\[[^\]\n]{1,120}\]\([^)\n]{1,200}\)/],
  ['leading heading marker', /^\s{0,3}#{1,6}\s/],
  ['bold markers', /\*\*[^*\n]{1,80}\*\*/],
  // Table separators are judged on the raw Markdown below: search text keeps
  // fenced code on purpose, so a `--- ---` found here may be a code sample.
];
for (const doc of searchIndex) {
  check(typeof doc.text === 'string' && doc.text.length > 400, `search doc ${doc.id}: body text too short`);
  if (!String(doc.id).startsWith('guide-')) {
    check(doc.url === `/articles/${doc.id}/`, `search doc ${doc.id}: bad url ${doc.url}`);
  }
  for (const [label, pattern] of markdownResidue) {
    check(!pattern.test(doc.text), `search doc ${doc.id}: ${label} left in text`);
  }
}
// The shipped text must equal markdownToText() of the source body. Deriving the
// expectation from the same Markdown keeps legitimate fenced table samples, while a
// divider that only survives into dist/search-index.json — single-column included —
// or any other drift fails here.
for (const doc of searchIndex) {
  const isGuide = String(doc.id).startsWith('guide-');
  const file = isGuide
    ? `src/content/guides/${String(doc.id).slice('guide-'.length)}.md`
    : `src/content/articles/${doc.id}.md`;
  const expectedText = markdownToText(stripFrontmatter(await readFile(join(root, file), 'utf8')));
  let at = 0;
  while (at < doc.text.length && doc.text[at] === expectedText[at]) at += 1;
  check(
    doc.text === expectedText,
    `search doc ${doc.id}: text drifts from ${file}`,
    `第 ${at} 个字符起：产物 ${JSON.stringify(doc.text.slice(at, at + 40))}，预期 ${JSON.stringify(
      expectedText.slice(at, at + 40),
    )}`,
  );
}
const reviewDoc = articleDocs.find((doc) => doc.id === 'claude-code-review');
check(Boolean(reviewDoc), 'search index missing claude-code-review');
check(Boolean(reviewDoc?.text.includes('git diff HEAD')), 'claude-code-review: fenced code content dropped from index');
check(
  Boolean(reviewDoc?.text.includes('### 已跟踪改动')),
  'claude-code-review: "#" inside a shell string must not be stripped as a heading',
);

// --- sitemap -----------------------------------------------------------------
const sitemapIndex = await readFile(join(dist, 'sitemap-index.xml'), 'utf8');
check(/https:\/\/aiguide\.zenty\.top\/sitemap-0\.xml/.test(sitemapIndex), 'sitemap-index missing sitemap-0.xml');
const sitemap = await readFile(join(dist, 'sitemap-0.xml'), 'utf8');
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const sitemapableRoutes = expectedRoutes.filter(
  (route) => route.endsWith('index.html') && route !== '/404.html' && route !== '/search/index.html',
);
check(
  sitemapUrls.length === sitemapableRoutes.length,
  `sitemap has ${sitemapUrls.length} urls, expected ${sitemapableRoutes.length}`,
);
for (const url of sitemapUrls) {
  check(url.startsWith(`${SITE}/`), `sitemap non-absolute url ${url}`);
  check(url.endsWith('/'), `sitemap url without trailing slash ${url}`);
}
check(!sitemapUrls.some((url) => url.includes('/search/')), 'sitemap must not include /search/');
check(!sitemapUrls.some((url) => url.includes('/404')), 'sitemap must not include 404');
for (const id of ARTICLE_IDS) {
  const loc = `${SITE}/articles/${id}/`;
  check(sitemapUrls.filter((url) => url === loc).length === 1, `sitemap should list ${loc} exactly once`);
}

// --- retired url + redirects -------------------------------------------------
const redirects = await readFile(join(dist, '_redirects'), 'utf8');
check(
  redirects.split('\n').some(
    (line) => line.trim() === '/start/claude-pro-limits/ /articles/claude-code-rate-limit-and-plan-choice/ 301',
  ),
  '_redirects missing 301 for /start/claude-pro-limits/',
);
check(
  redirects.split('\n').some(
    (line) => line.trim() === '/start/claude-pro-limits /articles/claude-code-rate-limit-and-plan-choice/ 301',
  ),
  '_redirects missing 301 for /start/claude-pro-limits without trailing slash',
);
check(
  !sitemapUrls.some((url) => url.endsWith('/start/claude-pro-limits/')),
  'sitemap must not list the retired /start/claude-pro-limits/',
);
check(!llmsTxt.includes('/start/claude-pro-limits/'), 'llms.txt must not link the retired /start/claude-pro-limits/');

// --- rss ---------------------------------------------------------------------
const rss = await readFile(join(dist, 'rss.xml'), 'utf8');
const rssLinks = [...rss.matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1]);
const rssItems = [...rss.matchAll(/<item>[\s\S]*?<\/item>/g)];
check(rssItems.length === ARTICLE_IDS.length, `rss has ${rssItems.length} items, expected ${ARTICLE_IDS.length}`);
for (const item of rssItems) {
  const link = item[0].match(/<link>([^<]+)<\/link>/)?.[1] ?? '';
  check(link.startsWith(`${SITE}/articles/`), `rss item link not absolute: ${link}`);
  check(link.endsWith('/'), `rss item link missing trailing slash: ${link}`);
}
check(rssLinks.includes(`${SITE}/`), 'rss channel link missing');
check(/<language>zh-cn<\/language>/.test(rss), 'rss language missing');
const rssIds = rssItems.map((item) =>
  (item[0].match(/<link>([^<]+)<\/link>/)?.[1] ?? '')
    .replace(`${SITE}/articles/`, '')
    .replace(/\/$/, ''),
);
check(new Set(rssIds).size === ARTICLE_IDS.length, `rss covers ${new Set(rssIds).size} unique articles, expected ${ARTICLE_IDS.length}`);
for (const id of ARTICLE_IDS) check(rssIds.includes(id), `rss missing ${id}`);

// --- robots ------------------------------------------------------------------
const robots = await readFile(join(dist, 'robots.txt'), 'utf8');
check(robots.includes(`Sitemap: ${SITE}/sitemap-index.xml`), 'robots.txt sitemap line wrong');
check(!/Disallow: \/search\//.test(robots), 'robots.txt must not disallow /search/ (noindex must be reachable)');
check(!/^Disallow:/m.test(robots), 'robots.txt should not disallow crawling');

// --- sitemap lastmod and author identity -------------------------------------
const sitemapLastmod = new Map();
for (const block of sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
  const loc = block[1].match(/<loc>([^<]+)<\/loc>/)?.[1] ?? '';
  const lastmod = block[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] ?? '';
  sitemapLastmod.set(loc, lastmod);
}
for (const [loc, lastmod] of sitemapLastmod) {
  if (!/\/(articles|start)\/[^/]+\/$/.test(loc)) {
    check(lastmod === '', `sitemap non-article/guide page should omit lastmod: ${loc}`);
  }
}

const AUTHOR_ID = `${SITE}/about/#author`;

for (const id of ARTICLE_IDS) {
  const route = `/articles/${id}/index.html`;
  const html = htmlByPath.get(route) ?? '';
  const article = jsonLdOf(html).find((block) => block['@type'] === 'Article');
  const dateModified = article?.['dateModified'];
  check(Boolean(dateModified), `${route}: Article missing dateModified`);
  check(/^\d{4}-\d{2}-\d{2}T/.test(dateModified ?? ''), `${route}: dateModified is not ISO (${dateModified})`);
  check(
    dateModified?.startsWith(sourceDates.get(id) ?? '~'),
    `${route}: dateModified does not match source frontmatter date`,
    `article ${dateModified}, source ${sourceDates.get(id)}`,
  );
  const loc = `${SITE}/articles/${id}/`;
  check(
    sitemapLastmod.get(loc) === dateModified,
    `${route}: sitemap lastmod must match Article dateModified`,
    `sitemap ${sitemapLastmod.get(loc)}, article ${dateModified}`,
  );
  check(!('wordCount' in (article ?? {})), `${route}: Article should not claim wordCount`);
  check(article?.author?.['@id'] === AUTHOR_ID, `${route}: author @id should be ${AUTHOR_ID}`);
  check(article?.author?.url === AUTHOR_ID, `${route}: author url should be ${AUTHOR_ID}`);
  check(/href="\/about\/#author"/.test(html), `${route}: missing visible author link`);
}

for (const slug of GUIDE_SLUGS) {
  const route = `/start/${slug}/index.html`;
  const html = htmlByPath.get(route) ?? '';
  const guide = jsonLdOf(html).find((block) => block['@type'] === 'TechArticle');
  const dateModified = guide?.['dateModified'];
  check(Boolean(dateModified), `${route}: TechArticle missing dateModified`);
  check(/^\d{4}-\d{2}-\d{2}T/.test(dateModified ?? ''), `${route}: dateModified is not ISO (${dateModified})`);
  check(
    dateModified?.startsWith(String(guideFrontmatter.get(slug)?.updatedAt ?? '~')),
    `${route}: dateModified does not match source frontmatter date`,
    `guide ${dateModified}, source ${guideFrontmatter.get(slug)?.updatedAt}`,
  );
  const loc = `${SITE}/start/${slug}/`;
  check(
    sitemapLastmod.get(loc) === dateModified,
    `${route}: sitemap lastmod must match TechArticle dateModified`,
    `sitemap ${sitemapLastmod.get(loc)}, guide ${dateModified}`,
  );
}

const aboutHtml = htmlByPath.get('/about/index.html') ?? '';
const aboutPage = jsonLdOf(aboutHtml).find((block) => block['@type'] === 'AboutPage');
check(aboutPage?.mainEntity?.['@id'] === AUTHOR_ID, 'about: mainEntity should reference /about/#author');
check(aboutPage?.mainEntity?.url === AUTHOR_ID, 'about: mainEntity url should be /about/#author');
check(ids(aboutHtml).has('author'), 'about: missing #author section');

// --- article chrome ----------------------------------------------------------
const firstArticle = htmlByPath.get('/articles/codex-first-task/index.html') ?? '';
check(/aria-label="本页目录"/.test(firstArticle), 'article: missing TOC');
check(/data-progress-bar/.test(firstArticle), 'article: missing reading progress bar');
check(/rel="next"/.test(firstArticle), 'article: missing next link');
check(/相关教程/.test(firstArticle), 'article: missing related section');
check(/class="rail/.test(firstArticle), 'article: missing route rail');

const home = htmlByPath.get('/index.html') ?? '';
check(/class="path-list"/.test(home), 'home: missing route list');

const pathsHtml = htmlByPath.get('/paths/index.html') ?? '';
// Articles may ship without joining a route; every configured step must still resolve.
const pathStepIds = pathsConfig.flatMap((path) => path.steps.map((step) => step.id));
check(
  new Set(pathStepIds).size === pathStepIds.length,
  'paths.json: 同一个 step.id 不能出现在多条路线中',
  pathStepIds.filter((id, index) => pathStepIds.indexOf(id) !== index).join(', '),
);
for (const id of pathStepIds) {
  check(ARTICLE_IDS.includes(id), `paths.json: step.id "${id}" 没有对应的文章文件`);
}
// 页脚也链文章，这里只数路线正文里的链接
const pathsMain = pathsHtml.split('<footer')[0];
const pathArticleLinks = [...pathsMain.matchAll(/href="\/articles\/([^"#?]+)\//g)].map(
  (match) => match[1],
);
check(
  pathArticleLinks.length === pathStepIds.length,
  `paths page has ${pathArticleLinks.length} article links, expected ${pathStepIds.length} configured steps`,
);
for (const id of pathStepIds) {
  const count = pathArticleLinks.filter((link) => link === id).length;
  check(count === 1, `paths page should link ${id} exactly once (found ${count})`);
}

// --- Pages CMS config -------------------------------------------------------
const pagesConfig = parseYaml(await readFile(join(root, '.pages.yml'), 'utf8'));
const contentEntries = pagesConfig?.content ?? [];
const entryNamed = (name) => contentEntries.find((entry) => entry?.name === name);
check(pagesConfig?.settings?.content?.merge === true, '.pages.yml: settings.content.merge 必须为 true');
check(contentEntries.length === 6, `.pages.yml: content 条目应为 6 个，实际 ${contentEntries.length} 个`);
for (const name of ['articles', 'guides', 'site', 'categories', 'paths', 'changelog']) {
  check(Boolean(entryNamed(name)), `.pages.yml: 缺少 ${name} 内容条目`);
}
const categoryOptions =
  (entryNamed('articles')?.fields ?? []).find((field) => field?.name === 'category')?.options?.values ?? [];
const pageCategorySlugs = categoryOptions.map((option) =>
  typeof option === 'object' && option !== null ? option.value : option,
);
const configCategorySlugs = categoriesConfig.map((category) => category.slug);
check(
  pageCategorySlugs.length === configCategorySlugs.length &&
    pageCategorySlugs.every((slug) => configCategorySlugs.includes(slug)),
  '.pages.yml: articles.category 选项必须与 src/data/categories.json 的 slug 完全一致',
  `pages ${pageCategorySlugs.join(',')} / json ${configCategorySlugs.join(',')}`,
);
for (const name of ['articles', 'guides']) {
  const entry = entryNamed(name);
  check(entry?.subfolders === false, `.pages.yml: ${name} 必须设置 subfolders: false`);
  check(entry?.operations?.delete === false, `.pages.yml: ${name} 必须禁止删除`);
  check(entry?.operations?.rename === false, `.pages.yml: ${name} 必须禁止重命名`);
}
const deployAction = (pagesConfig?.actions ?? []).find((action) => action?.workflow === 'deploy.yml');
check(Boolean(deployAction), '.pages.yml: 缺少指向 deploy.yml 的发布动作');
check(deployAction?.ref === 'main', '.pages.yml: 发布动作必须基于 main 分支');

const routeAnchors = [...pathsHtml.matchAll(/id="(route-\d+)"/g)].map((match) => match[1]);
check(routeAnchors.length === pathsConfig.length, `paths page should expose ${pathsConfig.length} route anchors, found ${routeAnchors.length}`);

// --- commercial CTA config check ---------------------------------------------
for (const slug of GUIDE_SLUGS) {
  const guideHtml = htmlByPath.get(`/start/${slug}/index.html`) ?? '';
  const hasShopLink = guideHtml.includes(siteConfig.shop.label);
  if (siteConfig.shop.enabled && siteConfig.shop.url) {
    check(hasShopLink, `/start/${slug}/index.html: expected shop CTA from site.json`);
  } else {
    check(!hasShopLink, `/start/${slug}/index.html: shop CTA should be hidden when disabled`);
    check(
      !guideHtml.includes('账号与代充咨询') && !guideHtml.includes('第三方渠道'),
      `/start/${slug}/index.html: consultancy copy should disappear when shop is disabled`,
    );
    check(
      guideHtml.includes('动手准备 · 账号与额度'),
      `/start/${slug}/index.html: setup note should fall back to in-site guidance`,
    );
    const fallbackLinks = guideHtml.split('setup-card-links')[1]?.split('</ul>')[0] ?? '';
    check(
      !fallbackLinks.includes(`href="/start/${slug}/"`),
      `/start/${slug}/index.html: setup note must not link to itself`,
    );
  }
}
// Articles render the same setup note without a shop action; keep that fallback live.
const noteArticle = htmlByPath.get('/articles/codex-first-task/index.html') ?? '';
check(noteArticle.includes('动手准备 · 账号与额度'), 'article setup note: missing in-site guidance eyebrow');
check(
  !noteArticle.includes('账号与代充咨询') && !noteArticle.includes('第三方渠道'),
  'article setup note: consultancy copy leaked into the no-shop fallback',
);
check(new Set(routeAnchors).size === routeAnchors.length, 'paths page route anchors must be unique');
for (const anchor of routeAnchors) {
  check(home.includes(`href="/paths/#${anchor}"`), `home: missing link to ${anchor}`);
}
const homeArticleLinks = [...home.matchAll(/href="\/articles\/[^"]+\/"/g)].length;
check(homeArticleLinks < ARTICLE_IDS.length, `home should preview routes, not list all ${ARTICLE_IDS.length} articles`);

// --- three-site catalog bridge -----------------------------------------------
// Both catalog buttons are built by buildOutboundHref from site.json, so judge the
// parsed href against that config: the CMS may add query/hash, switch the medium,
// or turn UTM appending off. A missing or unparsable href is a reported failure,
// never a thrown TypeError that aborts the remaining checks.
function checkCatalogAnchor(
  html,
  markerAttr,
  expectedRawUrl,
  campaignSlug,
  shop,
  label,
  report = check,
) {
  const anchorTag = html.match(new RegExp(`<a\\b[^>]*\\b${markerAttr}\\b[^>]*>`, 'i'))?.[0] ?? '';
  if (!anchorTag) {
    report(false, `${label}: catalog link markup not found`);
    return;
  }
  const rawHref = anchorTag.match(/\bhref="([^"]*)"/)?.[1] ?? '';
  let actual;
  try {
    actual = new URL(rawHref.replace(/&amp;/g, '&'));
  } catch {
    report(false, `${label}: catalog link href is not a valid URL (${JSON.stringify(rawHref)})`);
    return;
  }
  let expected;
  try {
    expected = new URL(expectedRawUrl);
  } catch {
    report(false, `${label}: configured catalog URL is not valid (${expectedRawUrl})`);
    return;
  }
  report(actual.origin === expected.origin, `${label}: catalog link changed origin (${actual.origin})`);
  report(actual.pathname === expected.pathname, `${label}: catalog link changed path (${actual.pathname})`);
  report(actual.hash === expected.hash, `${label}: catalog link dropped the hash (${actual.hash})`);
  // The builder owns exactly these UTM keys; every other key must survive untouched,
  // repeated values included: `?tag=a&tag=b` is one parameter, not just `a`.
  const managedUtm = shop.appendUtm
    ? [
        ['utm_source', shop.utmSource],
        ['utm_medium', shop.utmMedium],
        ['utm_campaign', campaignSlug],
      ].filter(([, value]) => Boolean(value))
    : [];
  const managedKeys = new Set(managedUtm.map(([key]) => key));
  const keys = new Set([...expected.searchParams.keys(), ...actual.searchParams.keys()]);
  for (const key of keys) {
    if (managedKeys.has(key)) continue;
    const want = JSON.stringify(expected.searchParams.getAll(key));
    const got = JSON.stringify(actual.searchParams.getAll(key));
    report(want === got, `${label}: catalog link changed ${key} (${got}, expected ${want})`);
  }
  // `get()` returns the first value, so a second conflicting one
  // (`utm_medium=partner&utm_medium=wrong`) would slip through; compare the full list.
  for (const [key, value] of managedUtm) {
    const got = JSON.stringify(actual.searchParams.getAll(key));
    report(
      got === JSON.stringify([value]),
      `${label}: catalog link ${key} should be exactly ${value} (got ${got})`,
    );
  }
  report(/target="_blank"/.test(anchorTag), `${label}: catalog link must open a new tab`);
  report(/rel="noopener nofollow"/.test(anchorTag), `${label}: catalog link must be noopener nofollow`);
}

const startIndex = htmlByPath.get('/start/index.html') ?? '';
const catalogUrl = siteConfig.shop.catalogUrl ?? '';
const originOf = (rawUrl) => {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return '';
  }
};
check(
  !siteConfig.shop.url || originOf(siteConfig.shop.url) === 'https://shop.subkit.cc',
  'site.json shop.url must stay on shop.subkit.cc',
  siteConfig.shop.url,
);
if (siteConfig.shop.enabled && catalogUrl) {
  check(
    originOf(catalogUrl) === 'https://www.subkit.cc',
    'site.json shop.catalogUrl must stay on www.subkit.cc',
    catalogUrl,
  );
  checkCatalogAnchor(startIndex, 'data-start-catalog', catalogUrl, 'start-table', siteConfig.shop, '/start/');
}
check(!home.includes('subkit.cc'), 'home: commercial outbound link must not appear on the landing page');

// --- guide catalog deep links (whitelisted www.subkit.cc) ----------------------
// The map is optional per guide: CMS editors may publish a guide with no vetted
// commercial page, and that guide must simply render without the second button.
const guideCatalogMap = siteConfig.shop.guideCatalogMap ?? {};
for (const [slug, entry] of Object.entries(guideCatalogMap)) {
  if (!GUIDE_SLUGS.includes(slug)) continue;
  check(
    /^https:\/\/www\.subkit\.cc\//.test(entry.url),
    `guideCatalogMap.${slug}: url must stay on www.subkit.cc`,
    entry.url,
  );
}
if (siteConfig.shop.enabled) {
  for (const slug of GUIDE_SLUGS) {
    const guideHtml = htmlByPath.get(`/start/${slug}/index.html`) ?? '';
    const entry = guideCatalogMap[slug];
    if (!entry) {
      check(
        !guideHtml.includes('data-guide-catalog'),
        `/start/${slug}/: no guideCatalogMap entry, but a catalog button was rendered`,
      );
      continue;
    }
    // Compare the rendered URL, not string prefixes: the configured URL may carry
    // its own query/hash, and UTM params are appended after them.
    checkCatalogAnchor(guideHtml, 'data-guide-catalog', entry.url, slug, siteConfig.shop, `/start/${slug}/`);
  }
}

// Whitelist behaviour itself, independent of what site.json happens to contain.
const { isAllowedGoodsUrl, buildOutboundHref } = await import('../src/lib/goods.ts');
for (const allowed of [
  'https://www.subkit.cc/',
  'https://www.subkit.cc/chatgpt-plus.html',
  'https://www.subkit.cc/ai-account.html?variant=plus#price',
  // Dot segments and %2e are only illegal in the path, not in query values.
  'https://www.subkit.cc/ai-account.html?range=1..5',
  'https://www.subkit.cc/ai-account.html?model=gpt%2E5',
]) {
  check(isAllowedGoodsUrl(allowed), `catalog whitelist should allow ${allowed}`);
}
for (const rejected of [
  'http://www.subkit.cc/chatgpt-plus.html',
  'https://www.subkit.cc:8443/chatgpt-plus.html',
  'https://user:pass@www.subkit.cc/chatgpt-plus.html',
  'https://www.subkit.cc/../etc/passwd',
  'https://www.subkit.cc/%2e%2e/admin.html',
  'https://www.subkit.cc/\\evil.html',
  'https://www.subkit.cc/chatgpt-plus.html\nSet-Cookie: x=1',
  'https://www.subkit.cc/scripts/evil.html',
  'https://www.subkit.cc/chatgpt-plus.php',
  'https://evil-www.subkit.cc/chatgpt-plus.html',
  'https://www.subkit.cc.evil.test/chatgpt-plus.html',
  // Apex redirects to www and the self-serve shop is not a static catalog page.
  'https://subkit.cc/ai-account.html',
  'https://shop.subkit.cc/ai-account.html',
  // The old catalog origin must stay out after the domain swap.
  'https://goods.subkit.cc/chatgpt-plus.html',
  'javascript:alert(1)',
  '',
]) {
  check(!isAllowedGoodsUrl(rejected), `catalog whitelist must reject ${JSON.stringify(rejected)}`);
}
for (const [raw, slug] of [
  ['https://www.subkit.cc/chatgpt-plus.html?from=guide#plans', 'pick-a-seller'],
  ['https://www.subkit.cc/ai-account.html?range=1..5', 'account-types'],
  ['https://www.subkit.cc/ai-account.html?model=gpt%2E5', 'account-types'],
]) {
  const source = new URL(raw);
  const taggedUrl = new URL(
    buildOutboundHref(raw, slug, { appendUtm: true, utmSource: 'aiguide', utmMedium: 'referral' }),
  );
  for (const [key, value] of source.searchParams) {
    check(taggedUrl.searchParams.get(key) === value, `buildOutboundHref dropped ${key}=${value} from ${raw}`);
  }
  check(taggedUrl.searchParams.get('utm_source') === 'aiguide', `buildOutboundHref missing utm_source for ${raw}`);
  check(taggedUrl.searchParams.get('utm_medium') === 'referral', `buildOutboundHref missing utm_medium for ${raw}`);
  check(taggedUrl.searchParams.get('utm_campaign') === slug, `buildOutboundHref missing utm_campaign for ${raw}`);
  check(taggedUrl.hash === source.hash, `buildOutboundHref dropped the hash from ${raw}`);
}

// Repeated keys and CMS UTM settings survive the outbound URL builder intact.
const dupRaw = 'https://www.subkit.cc/ai-account.html?tag=a&tag=b#price';
const dupTagged = new URL(
  buildOutboundHref(dupRaw, 'account-types', { appendUtm: true, utmSource: 'aiguide', utmMedium: 'partner' }),
);
check(
  JSON.stringify(dupTagged.searchParams.getAll('tag')) === '["a","b"]',
  `buildOutboundHref dropped a repeated key (${dupTagged.search})`,
);
check(dupTagged.searchParams.get('utm_medium') === 'partner', 'buildOutboundHref should use the configured utmMedium');
check(dupTagged.searchParams.get('utm_campaign') === 'account-types', 'buildOutboundHref lost utm_campaign');
check(dupTagged.hash === '#price', 'buildOutboundHref lost the hash');
check(
  buildOutboundHref(dupRaw, 'account-types', { appendUtm: false, utmSource: 'aiguide', utmMedium: 'referral' }) === dupRaw,
  'buildOutboundHref must leave the URL untouched when appendUtm is off',
);

// A missing button or an unparsable href is reported, never thrown.
const anchorReports = [];
const collectAnchorReport = (ok, message) => anchorReports.push({ ok, message });
checkCatalogAnchor(
  '<p>no catalog link here</p>',
  'data-guide-catalog',
  dupRaw,
  'account-types',
  siteConfig.shop,
  'missing',
  collectAnchorReport,
);
checkCatalogAnchor(
  '<a data-guide-catalog="true" href="" target="_blank" rel="noopener nofollow">x</a>',
  'data-guide-catalog',
  dupRaw,
  'account-types',
  siteConfig.shop,
  'empty',
  collectAnchorReport,
);
check(
  anchorReports.length === 2 && anchorReports.every((entry) => entry.ok === false),
  'checkCatalogAnchor should report a failure instead of throwing',
  JSON.stringify(anchorReports),
);
// Same helper accepts a legitimately tagged link for a non-default campaign setup.
const partnerShop = { appendUtm: true, utmSource: 'aiguide', utmMedium: 'partner' };
const partnerHref = buildOutboundHref(dupRaw, 'account-types', partnerShop);
checkCatalogAnchor(
  `<a href="${partnerHref.replace(/&/g, '&amp;')}" data-guide-catalog="true" target="_blank" rel="noopener nofollow">x</a>`,
  'data-guide-catalog',
  dupRaw,
  'account-types',
  partnerShop,
  'partner',
  collectAnchorReport,
);
const offShop = { appendUtm: false, utmSource: 'aiguide', utmMedium: 'referral' };
checkCatalogAnchor(
  `<a href="${dupRaw.replace(/&/g, '&amp;')}" data-guide-catalog="true" target="_blank" rel="noopener nofollow">x</a>`,
  'data-guide-catalog',
  dupRaw,
  'account-types',
  offShop,
  'utm-off',
  collectAnchorReport,
);
check(
  anchorReports.filter((entry) => entry.ok === false).length === 2,
  'checkCatalogAnchor should accept valid partner / utm-off links',
  JSON.stringify(anchorReports),
);
// A right first value plus a conflicting duplicate must still fail. Append the second
// value through URL so the duplicate stays in the query and `#price` stays the hash.
const duplicateUrl = new URL(partnerHref);
duplicateUrl.searchParams.append('utm_medium', 'wrong');
const duplicateHref = duplicateUrl.toString();
const duplicateReports = [];
checkCatalogAnchor(
  `<a href="${duplicateHref.replace(/&/g, '&amp;')}" data-guide-catalog="true" target="_blank" rel="noopener nofollow">x</a>`,
  'data-guide-catalog',
  dupRaw,
  'account-types',
  partnerShop,
  'duplicate-utm',
  (ok, message) => duplicateReports.push({ ok, message }),
);
check(
  duplicateUrl.hash === '#price',
  'the duplicate-UTM fixture must keep #price as the hash',
  duplicateUrl.href,
);
const duplicateFailures = duplicateReports.filter((entry) => !entry.ok);
check(
  duplicateFailures.length === 1 &&
    duplicateFailures.every(
      (entry) => entry.message.includes('utm_medium') && entry.message.includes('["partner","wrong"]'),
    ),
  'checkCatalogAnchor must reject a duplicated, conflicting utm_medium',
  JSON.stringify(duplicateReports),
);

// Commercial outbound links stay inside /start/; content pages must stay clean.
const commercialFreeRoutes = [
  '/index.html',
  '/tools/cost-calculator/index.html',
  ...ARTICLE_IDS.map((id) => `/articles/${id}/index.html`),
];
for (const route of commercialFreeRoutes) {
  const html = htmlByPath.get(route) ?? '';
  check(!html.includes('subkit.cc'), `${route}: commercial outbound link must not appear`);
}
for (const id of ARTICLE_IDS) {
  const html = htmlByPath.get(`/articles/${id}/index.html`) ?? '';
  check(!html.includes('账号与代充咨询'), `/articles/${id}/: consultancy copy must not appear`);
}

// markdownToText itself: header and cells survive, separator rows do not.
const tableSample = ['| 方案 | 月费 |', '| --- | --- |', '| Plus | $20 |', '| Pro | $200 |'].join('\n');
const flattened = markdownToText(tableSample);
check(
  flattened.includes('方案') && flattened.includes('$20') && flattened.includes('$200'),
  'markdownToText dropped table cells',
  flattened,
);
check(!/-{3,}/.test(flattened), 'markdownToText left a table separator behind', flattened);
const bareTable = ['方案 | 月费', '--- | ---', 'Plus | $20'].join('\n');
const bareText = markdownToText(bareTable);
check(
  bareText.includes('方案') && bareText.includes('$20') && !bareText.includes('---'),
  'markdownToText should clean a table without outer pipes',
  bareText,
);
const fencedSample = ['```', '| a | b |', '| --- | --- |', '```'].join('\n');
check(
  markdownToText(fencedSample).includes('---'),
  'markdownToText should not strip separators inside fenced code',
);

// A single-column GFM table is legal Markdown; its divider must go too.
const singleColumnText = markdownToText(['| 方案 |', '| --- |', '| 入门 |'].join('\n'));
check(
  singleColumnText === '方案 入门',
  'markdownToText should drop a single-column table divider',
  singleColumnText,
);
// Divider shapes Astro renders as tables but the narrow `| --- |` rule missed.
for (const [label, sample, expected] of [
  ['left single pipe', '| LeftPlan\n| ---\n| LeftEntry', 'LeftPlan LeftEntry'],
  ['right single pipe', 'RightPlan |\n--- |\nRightEntry |', 'RightPlan RightEntry'],
  ['short divider', '| MiniPlan |\n| - |\n| MiniEntry |', 'MiniPlan MiniEntry'],
  ['two-column short divider', '| A | B |\n|--|--|\n| C | D |', 'A B C D'],
]) {
  const text = markdownToText(sample);
  check(text === expected, `markdownToText should flatten a ${label} table to its cells`, text);
}
check(
  isGfmTableDelimiter('| --- |', '| 方案 |') &&
    isGfmTableDelimiter('| :-: |', '方案') &&
    isGfmTableDelimiter('--- | ---', '方案 | 月费') &&
    isGfmTableDelimiter('| - |', '| MiniPlan |'),
  'isGfmTableDelimiter should accept single-column, short and outer-pipe-less dividers',
);
check(
  !isGfmTableDelimiter('---', 'Plan') &&
    !isGfmTableDelimiter('---', undefined) &&
    !isGfmTableDelimiter('| --- |', '方案 | 月费') &&
    !isGfmTableDelimiter('| --- | --- |', '| 方案 |') &&
    !isGfmTableDelimiter('| --- |', '## 标题'),
  'isGfmTableDelimiter must reject thematic breaks, Setext underlines and mismatched headings',
);
const horizontalRuleText = markdownToText('前文\n\n---\n\n后文');
check(
  horizontalRuleText === '前文 --- 后文',
  'markdownToText should keep a horizontal rule as prose',
  horizontalRuleText,
);

// A real table plus a fenced table sample: prose separators go, the sample stays.
const mixedSample = [
  '正文表格：',
  '| 方案 | 月费 |',
  '| --- | --- |',
  '| Plus | $20 |',
  '',
  '单列表格：',
  '| 方案 |',
  '| --- |',
  '| 入门 |',
  '',
  '代码块里的表格示例：',
  '```md',
  '| a | b |',
  '| --- | --- |',
  '```',
].join('\n');
const mixedText = markdownToText(mixedSample);
check(
  mixedText.includes('方案') && mixedText.includes('$20') && mixedText.includes('入门'),
  'markdownToText dropped a real table in a mixed document',
  mixedText,
);
check(
  mixedText.includes('---'),
  'markdownToText dropped the fenced table sample in a mixed document',
  mixedText,
);

// A longer fence may wrap a shorter one: the inner ``` is content, so the table
// sample keeps its flattened divider and no fence run may leak into the text.
const nestedTilde = [
  '~~~~md',
  '```md',
  '| NestedA | NestedB |',
  '| --- | --- |',
  '| NestedX | NestedY |',
  '```',
  '~~~~',
].join('\n');
const nestedBacktick = nestedTilde.replace(/~~~~/g, '````');
for (const [label, sample] of [
  ['tilde', nestedTilde],
  ['backtick', nestedBacktick],
]) {
  const nestedText = markdownToText(sample);
  check(
    nestedText === 'NestedA NestedB --- --- NestedX NestedY',
    `markdownToText should keep a table sample inside a 4-${label} fence`,
    nestedText,
  );
  check(
    !nestedText.includes('```') && !nestedText.includes('~~~~') && !nestedText.includes('````'),
    `markdownToText left a fence run inside a 4-${label} block`,
    nestedText,
  );
}
// An inline triple-backtick span is not a fence opener and must not swallow the
// table that follows it.
check(openFence('```foo```') === null, 'an inline ```foo``` must not open a fence');
const inlineFenceText = markdownToText(['```foo```', '| a |', '| --- |', '| b |'].join('\n'));
check(
  !inlineFenceText.includes('---'),
  'an inline ```foo``` must not turn the next table into code',
  inlineFenceText,
);

// Table separators are legitimate inside fenced code, so the site-wide check blanks
// fences first, then looks for a surviving divider or its flattened `---` residue.
const withoutFences = (markdown) =>
  fenceLines(markdown)
    .map(({ line, fenced }) => (fenced ? '' : line))
    .join('\n');
const HORIZONTAL_RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const straySeparator = (markdown) =>
  stripTableSeparators(withoutFences(markdown))
    .split('\n')
    // A bare `---` is a thematic break, not a one-column divider.
    .filter((line) => !HORIZONTAL_RULE.test(line))
    .find(
      (line) =>
        // Inline code may quote `---` on purpose ("frontmatter 从第一行 `---` 开始").
        /-{3,}/.test(markdownToText(line.replace(/`[^`\n]*`/g, ' '))),
    );
check(
  !straySeparator(mixedSample),
  'mixed document: the fenced sample must not trip the prose separator check',
  straySeparator(mixedSample) ?? '',
);

const markdownSources = [
  ...ARTICLE_IDS.map((id) => `src/content/articles/${id}.md`),
  ...GUIDE_SLUGS.map((slug) => `src/content/guides/${slug}.md`),
];
for (const file of markdownSources) {
  const body = stripFrontmatter(await readFile(join(root, file), 'utf8'));
  // Same fence and divider rules as src/lib/markdown.ts: every divider Astro
  // renders as a table must be blanked, single-pipe and one-dash shapes included.
  const lines = fenceLines(body);
  const stripped = stripTableSeparators(body).split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const { line, fenced } = lines[index];
    const prev = lines[index - 1];
    if (fenced || !prev || prev.fenced || !isGfmTableDelimiter(line, prev.line)) continue;
    check(
      stripped[index] === '',
      `${file}:${index + 1}: table divider would leak into the search text`,
      line,
    );
  }
  const stray = straySeparator(body);
  check(!stray, `${file}: table separator left outside fenced code`, stray ?? '');
}

// --- cost: break-even is an exact decimal ceiling, not an IEEE-754 quotient ---
const { estimate, describeBreakEven } = await import('../src/lib/cost.ts');
const tier20 = (input) =>
  estimate({ days: 22, requestsPerDay: 30, fx: 7.2, ...input }).tiers.find(
    (tier) => tier.price === 20,
  );
const tier20BreakEven = (input) => tier20(input)?.breakEvenRequests;
const breakEvenText = (tier) => (tier ? describeBreakEven(tier) : '');
check(
  tier20BreakEven({ inputTokens: 1, outputTokens: 11, priceIn: 0.01, priceOut: 0.09 }) === 20_000_000n,
  'cost: $20 break-even should be exactly 20,000,000 requests',
);
check(
  tier20BreakEven({ inputTokens: 100, outputTokens: 100, priceIn: 0.04, priceOut: 1.96 }) === 100_000n,
  'cost: $20 break-even should be exactly 100,000 requests',
);
check(
  tier20BreakEven({ inputTokens: 1, outputTokens: 11, priceIn: 0.01, priceOut: 0.089999 }) ===
    20_000_221n,
  'cost: a non-integral quotient should still round up',
);
check(
  tier20BreakEven({ inputTokens: 0, outputTokens: 0, priceIn: 1, priceOut: 1 }) === null,
  'cost: zero token spend should have no finite break-even',
);

// 17-digit quotient: Number() would round the last digit away (...664).
const tinyPrice = tier20({ inputTokens: 1, outputTokens: 0, priceIn: 3e-10, priceOut: 0 });
check(
  tinyPrice?.breakEvenState === 'exact' && tinyPrice.breakEvenRequests === 66_666_666_666_666_667n,
  'cost: a break-even above 2^53 must keep every digit',
  String(tinyPrice?.breakEvenRequests),
);
check(
  breakEvenText(tinyPrice).includes('66,666,666,666,666,667'),
  'cost: the display must not round a 17-digit break-even',
  breakEvenText(tinyPrice),
);

// 1e-306 per token is a positive charge whose break-even is ~2e313: overflow, not $0.
const subnormalPrice = tier20({ inputTokens: 1, outputTokens: 0, priceIn: 1e-306, priceOut: 0 });
check(
  subnormalPrice?.breakEvenState === 'overflow' && subnormalPrice.breakEvenRequests === null,
  'cost: a break-even beyond the display range is overflow, never Infinity',
  String(subnormalPrice?.breakEvenRequests),
);
check(
  breakEvenText(subnormalPrice).includes('超出可展示范围') &&
    !breakEvenText(subnormalPrice).includes('当前单次费用为 $0'),
  'cost: overflow must not be reported as zero cost',
  breakEvenText(subnormalPrice),
);

// 1e-250 × 1e-250 underflows to 0 as a float, but the request is still paid.
const underflow = tier20({ inputTokens: 1e-250, outputTokens: 1, priceIn: 1e-250, priceOut: 1e-306 });
check(
  underflow?.breakEvenState === 'overflow' && underflow.breakEvenRequests === null,
  'cost: float underflow must fall back to the exact quotient, not Infinity',
  String(underflow?.breakEvenRequests),
);

// A request that really costs $0 still reports zero cost.
const zeroPrices = tier20({ inputTokens: 1000, outputTokens: 1000, priceIn: 0, priceOut: 0 });
check(
  zeroPrices?.breakEvenState === 'zero-cost' && zeroPrices.breakEvenRequests === null,
  'cost: zero prices should be zero-cost',
);
check(
  breakEvenText(zeroPrices).includes('当前单次费用为 $0，无有限盈亏平衡次数'),
  'cost: zero cost should keep its message',
  breakEvenText(zeroPrices),
);

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('smoke: OK');
