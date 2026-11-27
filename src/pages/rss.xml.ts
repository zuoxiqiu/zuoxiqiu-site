import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getExcerpt } from '../utils/content';

export const prerender = true;

const site = new URL('https://zuoxiqiu.com');

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const GET: APIRoute = async () => {
  const [thinking, ideas, mvps] = await Promise.all([
    getCollection('thinking'),
    getCollection('ideas'),
    getCollection('mvp'),
  ]);

  const items = [
    ...thinking.map((entry) => ({
      title: entry.data.title,
      link: new URL(`/thinking/${entry.id}/`, site).href,
      date: entry.data.date,
      description: entry.data.summary ?? getExcerpt(entry.body, 140),
      category: '思考',
    })),
    ...ideas.map((entry) => ({
      title: entry.data.title,
      link: new URL(`/ideas/${entry.id}/`, site).href,
      date: entry.data.date,
      description: getExcerpt(entry.body, 140),
      category: '想法',
    })),
    {
      title: 'Kimi K3：从零开始拆开一台“会思考、会看、会干活”的机器',
      link: new URL('/ideas/kimi-k3/', site).href,
      date: new Date('2026-07-29T00:00:00Z'),
      description:
        '从 token、矩阵、注意力与 MoE 开始，完整讲到 2.78 万亿参数架构、1M 上下文、训练、GPU 集群、推理缓存、评测与复杂案例。',
      category: '想法',
    },
    ...mvps.map((entry) => ({
      title: entry.data.title,
      link: new URL(`/mvp/${entry.id}/`, site).href,
      date: entry.data.date,
      description: getExcerpt(entry.body, 140),
      category: '实验',
    })),
  ].sort((a, b) => b.date.valueOf() - a.date.valueOf());

  const lastBuildDate = (items[0]?.date ?? new Date()).toUTCString();
  const itemsXml = items
    .map(
      (item) => `<item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(item.link)}</guid>
      <pubDate>${item.date.toUTCString()}</pubDate>
      <category>${escapeXml(item.category)}</category>
      <description>${escapeXml(item.description)}</description>
    </item>`
    )
    .join('\n    ');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>昨夕秋</title>
    <link>${site.href}</link>
    <atom:link href="${new URL('/rss.xml', site).href}" rel="self" type="application/rss+xml" />
    <description>开始得以拥有自己。昨夕秋，记录思考、想法与实验。</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    ${itemsXml}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
