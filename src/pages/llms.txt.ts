import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '../consts';
import { CATEGORIES, categoryName } from '../data/categories';
import { PATHS } from '../data/paths';
import { getAllArticles, articleHref, formatDate, updatedAt } from '../lib/articles';

const base = SITE.url.replace(/\/$/, '');
const abs = (path: string) => `${base}${path}`;
const routeAnchor = (code: string) => code.toLowerCase().replace(/\s+/g, '-');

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
    '',
    '每篇教程以真实仓库为前提，给出可执行步骤与可验证的验收依据；不追发布会节奏，也不做工具排行榜。',
    '',
    '## 规范地址与实体',
    '',
    `- 站点：${abs('/')}`,
    `- 作者：${SITE.author}（${abs('/about/#author')}）`,
    `- 语言：${SITE.locale}`,
    `- RSS：${abs('/rss.xml')}`,
    `- 内容最后更新：${formatDate(latest ?? new Date(0))}`,
    '',
    '## 核心入口',
    '',
    `- 首页：${abs('/')}`,
    `- 学习路线：${abs('/paths/')}`,
    `- 主题分类：${abs('/categories/')}`,
    `- 起步栏目（账号、额度与计费）：${abs('/start/')}`,
    `- 成本计算器：${abs('/tools/cost-calculator/')}`,
    `- 全部教程：${abs('/articles/')}`,
    `- RSS 订阅：${abs('/rss.xml')}`,
    '',
    '## 学习路线',
    '',
    ...PATHS.map(
      (path) =>
        `- ${path.title}：${abs(`/paths/#${routeAnchor(path.code)}`)} —— ${path.summary}`,
    ),
    '',
    '## 主题分类',
    '',
    ...CATEGORIES.map(
      (category) => `- ${category.name}：${abs(`/categories/${category.slug}/`)} —— ${category.blurb}`,
    ),
    '',
    '## 起步指南（账号与计费）',
    '',
    ...guides.map(
      (guide) =>
        `- ${guide.data.title}：${abs(`/start/${guide.id}/`)} —— ${guide.data.description}（更新于 ${formatDate(guide.data.updatedAt)}）`,
    ),
    '',
    '## 教程',
    '',
    ...articles.map(
      (article) =>
        `- ${article.data.title}：${abs(articleHref(article.id))} —— 分类：${categoryName(article.data.category)}；更新于 ${formatDate(updatedAt(article))}`,
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};