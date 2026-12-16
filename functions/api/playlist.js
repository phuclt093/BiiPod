import { callInnertube, extractPlaylistId, extractVideosFromInnertube, jsonResponse } from './_innertube.js';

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
    const listId = extractPlaylistId(url.searchParams.get('list') || '');
    if (!listId) return jsonResponse({ ok: false, error: 'Mã hoặc link Playlist YouTube không hợp lệ.', items: [] }, 400, 0);

    const data = await callInnertube('browse', { browseId: `VL${listId}` });
    let title = '';
    (function findTitle(o) {
      if (!o || typeof o !== 'object' || title) return;
      if (o.playlistHeaderRenderer?.title) { title = textOf(o.playlistHeaderRenderer.title); return; }
      if (o.pageHeaderViewModel?.title?.dynamicTextViewModel?.text) {
        title = textOf(o.pageHeaderViewModel.title.dynamicTextViewModel.text);
        return;
      }
      if (Array.isArray(o)) o.forEach(findTitle);
      else Object.values(o).forEach(findTitle);
    })(data);

    const items = extractVideosFromInnertube(data, 50);
    return jsonResponse({
      ok: true,
      listId,
      title: title || `Playlist ${listId.slice(0, 12)}`,
      items
    }, 200, 300);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
