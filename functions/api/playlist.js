import { callInnertube, extractPlaylistId, extractVideosFromInnertube, jsonResponse } from './_innertube.js';

function textOf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('');
  return '';
}

async function loadMix(listId) {
  const seed = listId.slice(2);
  const payload = { playlistId: listId };
  if (/^[A-Za-z0-9_-]{11}$/.test(seed)) payload.videoId = seed;
  const data = await callInnertube('next', payload);
  const panel = data?.contents?.twoColumnWatchNextResults?.playlist?.playlist;
  const items = [];
  const seen = new Set();
  for (const row of panel?.contents || []) {
    const v = row?.playlistPanelVideoRenderer;
    if (!v?.videoId || v.videoId.length !== 11 || seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const owner = v.shortBylineText?.runs?.[0] || v.longBylineText?.runs?.[0];
    items.push({
      id: v.videoId,
      title: textOf(v.title).trim(),
      author: textOf(v.shortBylineText || v.longBylineText).trim(),
      channelId: owner?.navigationEndpoint?.browseEndpoint?.browseId || '',
      duration: textOf(v.lengthText).trim(),
      thumb: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`
    });
    if (items.length >= 50) break;
  }
  return { title: textOf(panel?.title).trim(), items: items.filter((x) => x.title) };
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const listId = extractPlaylistId(url.searchParams.get('list') || '');
    if (!listId) return jsonResponse({ ok: false, error: 'Mã hoặc link Playlist YouTube không hợp lệ.', items: [] }, 400, 0);

    // Mix / Tuyển tập (RD…) do YouTube tự tạo không có trang browse VL…; danh sách nằm trong khung
    // playlist của trang xem (endpoint `next`). Mix kiểu RD + mã video cần kèm videoId gốc.
    if (/^RD/.test(listId)) {
      const mix = await loadMix(listId).catch(() => null);
      if (mix && mix.items.length) {
        return jsonResponse({ ok: true, listId, isMix: true, title: mix.title || `Tuyển tập ${listId.slice(0, 12)}`, items: mix.items }, 200, 300);
      }
    }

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
