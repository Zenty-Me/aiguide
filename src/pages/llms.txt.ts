import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '../consts';
import { CATEGORIES, categoryName } from '../data/categories';
import { PATHS } from '../data/paths';
import { getAllArticles, articleHref, formatDate, updatedAt } from '../lib/articles';

const base = SITE.url.replace(/\/$/, '');
const abs = (path: string) => `${base}${path}`;
const routeAnchor = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
/** `- [name](url): note` — the link list format llmstxt.org parsers expect. */
const link = (title: string, url: string, note: string) => `- [${title}](${url}): ${note}`;

export const GET: APIRoute = async () => {
  const articles = await getAllArticles();
  const guides = (await getCollection('guides')).sort(
    (a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id),
  );
  // Same date the article pages and sitemap already use; never a build timestamp.
  const latest = [...articles.map(updatedAt), ...guides.map((guide) => guide.data.updatedAt)].sort(
    (a, b) => b.getTime() - a.getTime(),
  )[0];

  const lines = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.description}`,
    '> 每篇教程以真实仓库为前提，给出可执行步骤与可验证的验收依据；不追发布会节奏，也不做工具排行榜。',
    `> 语言：${SITE.locale} · 作者：${SITE.author}（${abs('/about/#author')}）`,
    `> 内容最后更新：${formatDate(latest ?? new Date(0))} · 规范地址：${abs('/')}`,
    '',
    '## 核心入口',
    '',
    link('首页', abs('/'), '最新教程、学习路线与站点导览'),
    link('学习路线', abs('/paths/'), '按目标组织的分阶段学习顺序'),
    link('主题分类', abs('/categories/'), '按 Codex、Claude Code、MCP、Skills 等主题浏览'),
    link('起步栏目', abs('/start/'), '账号类型、订阅与 API 计费、渠道判断'),
    link('成本计算器', abs('/tools/cost-calculator/'), '订阅月费与 API 按量计费的盈亏点估算'),
    link('全部教程', abs('/articles/'), '按更新时间排列的完整教程列表'),
    link('RSS 订阅', abs('/rss.xml'), '仅包含教程文章的更新流'),
    '',
    '## 学习路线',
    '',
    ...PATHS.map((path) =>
      link(path.title, abs(`/paths/#${routeAnchor(path.code)}`), path.summary),
    ),
    '',
    '## 主题分类',
    '',
    ...CATEGORIES.map((category) =>
      link(category.name, abs(`/categories/${category.slug}/`), category.blurb),
    ),
    '',
    '## 起步指南（账号与计费）',
    '',
    ...guides.map((guide) =>
      link(
        guide.data.title,
        abs(`/start/${guide.id}/`),
        `${guide.data.description}（更新于 ${formatDate(guide.data.updatedAt)}）`,
      ),
    ),
    '',
    '## 教程',
    '',
    ...articles.map((article) =>
      link(
        article.data.title,
        abs(articleHref(article.id)),
        `分类：${categoryName(article.data.category)}；更新于 ${formatDate(updatedAt(article))}`,
      ),
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};