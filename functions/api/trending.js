import {
  callInnertube,
  encodeYoutubeSearchParams,
  extractVideosFromInnertube,
  jsonResponse
} from './_innertube.js';

const CATEGORY_QUERIES = {
  all: 'video thịnh hành việt nam mới nhất',
  music: 'nhạc việt mới nhất 2026 MV chính thức',
  gaming: 'gaming việt nam mới nhất highlight',
  tech: 'công nghệ lập trình review điện thoại mới nhất',
  movies: 'review phim hay giải trí việt nam mới nhất',
  news: 'tin tức thời sự việt nam hôm nay',
  edu: 'kiến thức thú vị khoa học tiếng việt'
};

const LIVE_QUERIES = {
  all: 'trực tiếp việt nam',
  music: 'nhạc chill trực tiếp việt nam',
  gaming: 'livestream game việt nam',
  tech: 'công nghệ trực tiếp',
  movies: 'phim trực tiếp việt nam',
  news: 'thời sự trực tiếp việt nam',
  edu: 'học tiếng anh trực tiếp'
};

const CHANNEL_QUERIES = {
  all: 'việt nam official',
  music: 'nhạc việt official',
  gaming: 'gaming việt nam',
  tech: 'công nghệ review việt nam',
  movies: 'review phim việt nam',
  news: 'tin tức việt nam',
  edu: 'kiến thức khoa học việt nam'
};

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const cat = (url.searchParams.get('cat') || 'all').toLowerCase();
    const upload = (url.searchParams.get('upload') || '').trim();
    const type = (url.searchParams.get('type') || '').trim();
    const duration = (url.searchParams.get('duration') || '').trim();
    const sort = (url.searchParams.get('sort') || '').trim();

    const baseMap = type === 'live' ? LIVE_QUERIES : (type === 'channel' ? CHANNEL_QUERIES : CATEGORY_QUERIES);
    const query = baseMap[cat] || baseMap.all;
    const payload = { query };
    const sp = encodeYoutubeSearchParams({ upload, type, duration, sort });
    if (sp) payload.params = sp;

    const data = await callInnertube('search', payload);
    const items = extractVideosFromInnertube(data, 24);
    return jsonResponse({ ok: true, category: cat, filters: { upload, type, duration, sort }, items }, 200, 180);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
