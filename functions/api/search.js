import { callInnertube, extractVideoId, extractVideosFromInnertube, jsonResponse } from './_innertube.js';

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return jsonResponse({ ok: false, error: 'Thiếu từ khóa tìm kiếm.', items: [] }, 400, 0);

    const directId = extractVideoId(q);
    if (directId) {
      return jsonResponse({
        ok: true,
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

    const data = await callInnertube('search', { query: q });
    const items = extractVideosFromInnertube(data, 24);
    return jsonResponse({ ok: true, query: q, items }, 200, 120);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
