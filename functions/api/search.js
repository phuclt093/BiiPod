import {
  callInnertube,
  encodeYoutubeSearchParams,
  extractVideoId,
  extractVideosFromInnertube,
  jsonResponse
} from './_innertube.js';
import { biliSearch, extractBiliId } from './_bilibili.js';

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const provider = (url.searchParams.get('provider') || 'youtube').trim().toLowerCase();
    if (!q) return jsonResponse({ ok: false, error: 'Thiếu từ khóa tìm kiếm.', items: [] }, 400, 0);

    const directBili = extractBiliId(q);
    if (directBili) {
      return jsonResponse({
        ok: true,
        provider: 'bilibili',
        directVideoId: directBili,
        items: [{
          id: directBili,
          title: `Mở trực tiếp Bilibili (${directBili})`,
          author: 'Bilibili',
          source: 'bilibili',
          duration: '',
          views: '',
          published: '',
          thumb: ''
        }]
      }, 200, 120);
    }

    const directId = extractVideoId(q);
    if (directId) {
      return jsonResponse({
        ok: true,
        provider: 'youtube',
        directVideoId: directId,
        items: [{
          id: directId,
          title: `Mở trực tiếp video (${directId})`,
          author: 'YouTube',
          duration: '',
          views: '',
          published: '',
          thumb: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`
        }]
      }, 200, 120);
    }

    if (provider === 'bilibili') {
      const biliCookie = context.request.headers.get('X-Bili-Cookie') || '';
      const items = await biliSearch(q, 28, biliCookie);
      return jsonResponse({
        ok: true,
        provider: 'bilibili',
        query: q,
        items
      }, 200, biliCookie ? 0 : 90);
    }

    const upload = (url.searchParams.get('upload') || '').trim().toLowerCase();
    const type = (url.searchParams.get('type') || '').trim().toLowerCase();
    const duration = (url.searchParams.get('duration') || '').trim().toLowerCase();
    const sort = (url.searchParams.get('sort') || '').trim().toLowerCase();

    const sp = encodeYoutubeSearchParams({ upload, type, duration, sort });
    const payload = { query: q };
    if (sp) payload.params = sp;

    const data = await callInnertube('search', payload);
    const items = extractVideosFromInnertube(data, 28);
    return jsonResponse({
      ok: true,
      provider: 'youtube',
      query: q,
      filters: { upload, type, duration, sort, sp },
      items
    }, 200, 90);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
