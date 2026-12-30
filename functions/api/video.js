import {
  callInnertube,
  extractVideoId,
  extractVideosFromInnertube,
  fetchPlayerStreams,
  jsonResponse
} from './_innertube.js';
import { extractBiliId, fetchBiliVideo } from './_bilibili.js';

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
    const rawId = (url.searchParams.get('id') || '').trim();

    const part = url.searchParams.get('part');
    const biliId = extractBiliId(rawId);
    if (biliId) {
      const biliCookie = context.request.headers.get('X-Bili-Cookie') || '';
      const biliRes = await fetchBiliVideo(biliId, biliCookie, !['main', 'play', 'details'].includes(part), part);
      if (!biliRes.ok) return jsonResponse(biliRes, 404, 0);
      return jsonResponse(biliRes, 200, biliCookie ? 0 : 60);
    }

    const id = extractVideoId(rawId);
    if (!id) return jsonResponse({ ok: false, error: 'Mã video không hợp lệ.' }, 400, 0);

    if (part === 'streams') {
      const streams = await fetchPlayerStreams(id);
      return jsonResponse({ ok: streams.ok, streams }, 200, 0);
    }

    const [nextData, streamInfo] = await Promise.all([
      callInnertube('next', { videoId: id }),
      part === 'main' ? null : fetchPlayerStreams(id)
    ]);

    let title = '';
    let author = '';
    let channelId = '';
    let channelAvatar = '';
    let subscribers = '';
    let views = '';
    let published = '';
    let description = '';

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
        const owner = s.owner?.videoOwnerRenderer;
        if (!author && owner) author = textOf(owner.title);
        if (!channelId && owner?.navigationEndpoint?.browseEndpoint?.browseId) {
          channelId = owner.navigationEndpoint.browseEndpoint.browseId;
        }
        if (!channelAvatar && owner?.thumbnail?.thumbnails?.length) {
          const ts = owner.thumbnail.thumbnails;
          channelAvatar = ts[ts.length - 1]?.url || '';
        }
        if (!subscribers && owner) subscribers = textOf(owner.subscriberCountText);
        if (!description && s.attributedDescription?.content) description = s.attributedDescription.content;
        if (!description && s.description) description = textOf(s.description);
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
        channelId,
        channelAvatar,
        subscribers,
        views,
        published,
        description: (description || '').slice(0, 2500),
        playableInEmbed: streamInfo?.playableInEmbed,
        thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
      },
      streams: streamInfo,
      related
    }, 200, 60);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, 0);
  }
}
