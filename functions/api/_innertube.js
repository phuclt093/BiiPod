/* BiiPod Innertube Helper cho Cloudflare Pages Functions (0đ server, không cần API key) */

export const YT_CONTEXT = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20250101.00.00',
    hl: 'vi',
    gl: 'VN'
  }
};

export function jsonResponse(data, status = 200, maxAge = 60) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': maxAge > 0 ? `public, max-age=${maxAge}` : 'no-store'
    }
  });
}

export function extractVideoId(raw) {
  const s = String(raw || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const v = u.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
    if (m) return m[2];
    if (u.hostname.includes('youtu.be')) {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) return seg;
    }
  } catch (_) {}
  return '';
}

export function extractPlaylistId(raw) {
  const s = String(raw || '').trim();
  if (/^(PL|RD|UU|LL|OLAK5uy_)[A-Za-z0-9_-]{8,}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const list = u.searchParams.get('list');
    if (list && /^[A-Za-z0-9_-]{10,}$/.test(list)) return list;
  } catch (_) {}
  return '';
}

function textOf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('');
  return '';
}

export function extractVideosFromInnertube(root, limit = 24) {
  const out = [];
  const seen = new Set();

  function pushItem(item) {
    if (!item || !item.id || item.id.length !== 11 || !item.title || seen.has(item.id)) return;
    seen.add(item.id);
    out.push({
      id: item.id,
      title: item.title.trim(),
      author: (item.author || '').trim(),
      duration: (item.duration || '').trim(),
      views: (item.views || '').trim(),
      published: (item.published || '').trim(),
      thumb: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`
    });
  }

  (function walk(o) {
    if (!o || typeof o !== 'object' || out.length >= limit) return;

    if (o.playlistVideoRenderer && o.playlistVideoRenderer.videoId) {
      const v = o.playlistVideoRenderer;
      pushItem({
        id: v.videoId,
        title: textOf(v.title),
        author: textOf(v.shortBylineText),
        duration: textOf(v.lengthText),
        views: '',
        published: ''
      });
      return;
    }

    if (o.videoRenderer && o.videoRenderer.videoId) {
      const v = o.videoRenderer;
      pushItem({
        id: v.videoId,
        title: textOf(v.title),
        author: textOf(v.ownerText) || textOf(v.longBylineText) || textOf(v.shortBylineText),
        duration: textOf(v.lengthText),
        views: textOf(v.shortViewCountText) || textOf(v.viewCountText),
        published: textOf(v.publishedTimeText)
      });
      return;
    }

    if (o.compactVideoRenderer && o.compactVideoRenderer.videoId) {
      const v = o.compactVideoRenderer;
      pushItem({
        id: v.videoId,
        title: textOf(v.title),
        author: textOf(v.shortBylineText) || textOf(v.longBylineText),
        duration: textOf(v.lengthText),
        views: textOf(v.shortViewCountText) || textOf(v.viewCountText),
        published: textOf(v.publishedTimeText)
      });
      return;
    }

    if (o.lockupViewModel && o.lockupViewModel.contentId) {
      const m = o.lockupViewModel;
      const meta = m.metadata?.lockupMetadataViewModel;
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const author = rows[0]?.metadataParts?.[0]?.text?.content || '';
      const views = rows[1]?.metadataParts?.[0]?.text?.content || '';
      const published = rows[1]?.metadataParts?.[1]?.text?.content || '';
      let duration = '';
      const overlays = m.contentImage?.thumbnailViewModel?.overlays || [];
      for (const ov of overlays) {
        const badgeTxt = ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text;
        if (badgeTxt) { duration = badgeTxt; break; }
      }
      pushItem({
        id: m.contentId,
        title: textOf(meta?.title),
        author,
        duration,
        views,
        published
      });
      return;
    }

    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) walk(o[i]);
    } else {
      const vals = Object.values(o);
      for (let i = 0; i < vals.length; i++) walk(vals[i]);
    }
  })(root);

  return out;
}

export async function callInnertube(endpoint, payload) {
  const resp = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8'
    },
    body: JSON.stringify(Object.assign({ context: YT_CONTEXT }, payload))
  });
  if (!resp.ok) throw new Error(`Innertube HTTP ${resp.status}`);
  return resp.json();
}
