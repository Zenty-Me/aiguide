import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getAllArticles, markdownToText, articleHref } from '../lib/articles';
import { categoryName } from '../data/categories';
import type { SearchDoc } from '../lib/search';

export const GET: APIRoute = async () => {
  const articles = await getAllArticles();
  const guides = (await getCollection('guides')).sort(
    (a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id),
  );

  const docs: SearchDoc[] = [
    ...articles.map((article) => ({
      id: article.id,
      title: article.data.title,
      description: article.data.description,
      category: article.data.category,
      categoryName: categoryName(article.data.category),
      difficulty: article.data.difficulty,
      tags: article.data.tags,
      url: articleHref(article.id),
      text: markdownToText(article.body ?? ''),
    })),
    ...guides.map((guide) => ({
      id: `guide-${guide.id}`,
      title: guide.data.title,
      description: guide.data.description,
      category: 'start',
      categoryName: '起步',
      difficulty: '起步指南',
      tags: ['起步', '账号', '计费', guide.data.kicker].filter(Boolean),
      url: `/start/${guide.id}/`,
      text: markdownToText(guide.body ?? ''),
    })),
  ];

  return new Response(JSON.stringify(docs), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};