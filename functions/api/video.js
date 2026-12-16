import { callInnertube, extractVideoId, extractVideosFromInnertube, jsonResponse } from './_innertube.js';

function textOf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('');
  return '';
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const id = extractVideoId(url.searchParams.get('id') || '');
    if (!id) return jsonResponse({ ok: false, error: 'Mã video không hợp lệ.' }, 400, 0);

    const nextData = await callInnertube('next', { videoId: id });
    let title = '';
    let author = '';
    let views = '';
    let published = '';

    (function findMeta(o) {
      if (!o || typeof o !== 'object') return;
      if (o.videoPrimaryInfoRenderer) {
        const p = o.videoPrimaryInfoRenderer;
        if (!title) title = textOf(p.title);
        if (!views) views = textOf(p.viewCount?.videoViewCountRenderer?.viewCount) || textOf(p.viewCount?.videoViewCountRenderer?.shortViewCount);
        if (!published) published = textOf(p.dateText);
      }
      if (o.videoSecondaryInfoRenderer) {
        const s = o.videoSecondaryInfoRenderer;
        if (!author) author = textOf(s.owner?.videoOwnerRenderer?.title);
      }
      if (Array.isArray(o)) {
        for (let i = 0; i < o.length; i++) findMeta(o[i]);
      } else {
        const vals = Object.values(o);
        for (let i = 0; i < vals.length; i++) findMeta(vals[i]);
      }
    })(nextData);

    const related = extractVideosFromInnertube(nextData, 20).filter((x) => x.id !== id);
    return jsonResponse({
      ok: true,
      video: {
        id,
        title: title || `Video ${id}`,
        author: author || 'YouTube',
        views,
        published,
        thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
      },
      related
    }, 200, 180);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, 0);
  }
}
