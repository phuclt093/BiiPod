import { callInnertube, extractVideosFromInnertube, jsonResponse } from './_innertube.js';

const CATEGORY_QUERIES = {
  all: 'video thịnh hành việt nam mới nhất',
  music: 'nhạc việt mới nhất 2026 MV chính thức',
  gaming: 'gaming việt nam mới nhất highlight',
  tech: 'công nghệ lập trình review điện thoại mới nhất',
  movies: 'review phim hay giải trí việt nam mới nhất',
  news: 'tin tức thời sự việt nam hôm nay',
  edu: 'kiến thức thú vị khoa học tiếng việt'
};

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const cat = (url.searchParams.get('cat') || 'all').toLowerCase();
    const query = CATEGORY_QUERIES[cat] || CATEGORY_QUERIES.all;
    const data = await callInnertube('search', { query });
    const items = extractVideosFromInnertube(data, 24);
    return jsonResponse({ ok: true, category: cat, items }, 200, 300);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
