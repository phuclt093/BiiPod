/* BiiPod Innertube Helper — Search Filters (Protobuf sp), Player Streams (IOS/ANDROID), Playlist & Related */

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

/**
 * Mã hóa chuẩn tham số bộ lọc tìm kiếm YouTube (Protobuf `sp`) hỗ trợ kết hợp nhiều bộ lọc cùng lúc.
 */
export function encodeYoutubeSearchParams({ upload = '', type = '', duration = '', sort = '' } = {}) {
  const sortMap = { rating: 1, date: 2, views: 3 };
  const uploadMap = { hour: 1, today: 2, week: 3, month: 4, year: 5 };
  const typeMap = { video: 1, channel: 2, playlist: 3, movie: 4, shorts: 9 };
  const durMap = { short: 1, long: 2, medium: 3 };

  const bytes = [];
  if (sortMap[sort]) {
    bytes.push(0x08, sortMap[sort]);
  }

  const sub = [];
  if (uploadMap[upload]) sub.push(0x08, uploadMap[upload]);
  if (type === 'live') {
    sub.push(0x10, 1); // type=video
    sub.push(0x40, 1); // feature=live
  } else if (typeMap[type]) {
    sub.push(0x10, typeMap[type]);
  }
  if (type !== 'shorts' && durMap[duration]) sub.push(0x18, durMap[duration]);

  if (sub.length > 0) {
    bytes.push(0x12, sub.length, ...sub);
  }
  if (!bytes.length) return '';

  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function extractChannelId(raw) {
  const s = String(raw || '').trim();
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const m = u.pathname.match(/\/channel\/(UC[A-Za-z0-9_-]{20,})/);
    if (m) return m[1];
  } catch (_) {}
  return '';
}

function normalizeUrl(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  return s;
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
    if (!item || !item.id || !item.title || seen.has(item.id)) return;
    if (!item.isPlaylist && !item.isChannel && item.id.length !== 11) return;
    seen.add(item.id);
    out.push({
      id: item.id,
      title: item.title.trim(),
      author: (item.author || '').trim(),
      channelId: (item.channelId || '').trim(),
      handle: (item.handle || '').trim(),
      subscribers: (item.subscribers || '').trim(),
      description: (item.description || '').trim(),
      duration: (item.duration || '').trim(),
      views: (item.views || '').trim(),
      published: (item.published || '').trim(),
      isLive: !!item.isLive,
      isPlaylist: !!item.isPlaylist,
      isChannel: !!item.isChannel,
      videoCount: item.videoCount || '',
      thumb: normalizeUrl(item.thumb) || (item.isChannel ? '' : `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`)
    });
  }

  (function walk(o) {
    if (!o || typeof o !== 'object' || out.length >= limit) return;

    if (o.channelRenderer && o.channelRenderer.channelId) {
      const c = o.channelRenderer;
      const thumbs = c.thumbnail?.thumbnails || [];
      const thumb = thumbs.length ? (thumbs[thumbs.length - 1]?.url || '') : '';
      const subA = textOf(c.subscriberCountText);
      const subB = textOf(c.videoCountText);
      let handle = '';
      let subscribers = '';
      if (subA.startsWith('@')) { handle = subA; subscribers = subB; }
      else if (subB.startsWith('@')) { handle = subB; subscribers = subA; }
      else { subscribers = subA || subB; }
      pushItem({
        id: c.channelId,
        channelId: c.channelId,
        title: textOf(c.title),
        author: textOf(c.title),
        handle,
        subscribers,
        description: textOf(c.descriptionSnippet),
        isChannel: true,
        thumb
      });
      return;
    }

    if (o.playlistRenderer && o.playlistRenderer.playlistId) {
      const p = o.playlistRenderer;
      const thumb = p.thumbnails?.[0]?.thumbnails?.[0]?.url || '';
      pushItem({
        id: p.playlistId,
        title: textOf(p.title),
        author: textOf(p.shortBylineText) || textOf(p.longBylineText),
        isPlaylist: true,
        videoCount: String(p.videoCount || ''),
        thumb
      });
      return;
    }

    if (o.playlistVideoRenderer && o.playlistVideoRenderer.videoId) {
      const v = o.playlistVideoRenderer;
      pushItem({
        id: v.videoId,
        title: textOf(v.title),
        author: textOf(v.shortBylineText),
        duration: textOf(v.lengthText)
      });
      return;
    }

    if (o.videoRenderer && o.videoRenderer.videoId) {
      const v = o.videoRenderer;
      const dur = textOf(v.lengthText);
      const isLive = !dur && JSON.stringify(v.badges || []).includes('LIVE');
      const ownerRun = v.ownerText?.runs?.[0] || v.longBylineText?.runs?.[0] || v.shortBylineText?.runs?.[0];
      const channelId = ownerRun?.navigationEndpoint?.browseEndpoint?.browseId || '';
      pushItem({
        id: v.videoId,
        title: textOf(v.title),
        author: textOf(v.ownerText) || textOf(v.longBylineText) || textOf(v.shortBylineText),
        channelId,
        duration: isLive ? 'TRỰC TIẾP' : dur,
        views: textOf(v.shortViewCountText) || textOf(v.viewCountText),
        published: textOf(v.publishedTimeText),
        isLive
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
      const isPlaylist = m.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST'
        || Boolean(m.contentImage?.collectionThumbnailViewModel);
      const meta = m.metadata?.lockupMetadataViewModel;
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      let author = '';
      let views = '';
      let published = '';
      if (!isPlaylist && rows.length === 1) {
        const parts = rows[0]?.metadataParts || [];
        views = parts[0]?.text?.content || '';
        published = parts[1]?.text?.content || '';
      } else {
        author = rows[0]?.metadataParts?.[0]?.text?.content || '';
        views = isPlaylist ? '' : (rows[1]?.metadataParts?.[0]?.text?.content || '');
        published = isPlaylist ? '' : (rows[1]?.metadataParts?.[1]?.text?.content || '');
      }
      const thumbVm = m.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel
        || m.contentImage?.thumbnailViewModel;
      const sources = thumbVm?.image?.sources || [];
      const thumb = sources.length ? (sources[sources.length - 1]?.url || '') : '';
      let duration = '';
      let videoCount = '';
      const overlays = thumbVm?.overlays || [];
      for (const ov of overlays) {
        const badgeTxt = ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges?.[0]?.thumbnailBadgeViewModel?.text;
        if (badgeTxt) {
          if (isPlaylist) videoCount = badgeTxt;
          else duration = badgeTxt;
          break;
        }
      }
      pushItem({
        id: m.contentId,
        title: textOf(meta?.title),
        author,
        duration,
        views,
        published,
        isPlaylist,
        videoCount,
        thumb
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

// Trang kết quả công khai dùng cùng tham số sp và cấu trúc kết quả tìm kiếm.
async function publicSearch({query, params}, origin) {
  const qs = new URLSearchParams({search_query: query, hl: 'vi', gl: 'VN'});
  if (params) qs.set('sp', params);
  const data = await publicYoutubeData(origin + '/results?' + qs, 4500);
  const results = data.contents?.twoColumnSearchResultsRenderer?.primaryContents
    ?? data.contents?.sectionListRenderer;
  if (!results) throw new Error('Thiếu danh sách kết quả YouTube');
  return results;
}

export async function publicYoutubeData(url, timeout = 6500) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error('YouTube HTTP ' + response.status);
  const html = await response.text();
  const match = html.match(/var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s);
  if (!match) throw new Error('Thiếu dữ liệu tìm kiếm YouTube');
  return JSON.parse(match[1]);
}

// Shorts có thẻ riêng. Không suy đoán từ thời lượng hoặc hashtag.
export function extractShorts(root, limit = 30) {
  const items = new Map();
  function visit(node) {
    if (!node || typeof node !== 'object' || items.size >= limit) return;
    const card = node.shortsLockupViewModel || node.reelItemRenderer;
    if (!card) {
      Object.values(node).forEach(visit);
      return;
    }
    const endpoint = card.onTap?.innertubeCommand?.reelWatchEndpoint;
    const id = endpoint?.videoId || card.videoId;
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '') || items.has(id)) return;
    const meta = card.overlayMetadata;
    const stats = textOf(meta?.secondRow?.metadataParts?.[0]?.text) ||
      textOf(meta?.secondaryText) || textOf(card.viewCountText);
    const [views, published = ''] = stats.split(' · ');
    const thumb = card.thumbnailViewModel?.image?.sources?.[0]?.url ||
      endpoint?.thumbnail?.thumbnails?.[0]?.url || card.thumbnail?.thumbnails?.[0]?.url;
    items.set(id, {
      id, isShort: true, views, published,
      title: textOf(meta?.primaryText) || textOf(card.headline) || card.accessibilityText || 'Shorts',
      thumb: normalizeUrl(thumb) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    });
  }
  visit(root);
  return [...items.values()];
}

export async function callInnertube(endpoint, payload) {
  if (endpoint === 'search') {
    // Ba lần thử phải nằm trong giới hạn 15 giây của giao diện.
    for (const origin of ['https://www.youtube.com', 'https://m.youtube.com']) {
      try {
        return await publicSearch(payload, origin);
      } catch {
        // Thử trang tiếp theo rồi đến API Innertube.
      }
    }
  }
  const resp = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    signal: AbortSignal.timeout(endpoint === 'search' ? 4000 : 6500),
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

/**
 * Lấy trực tiếp metadata phát & luồng stream (MP4/M4A/HLS) qua Innertube IOS/ANDROID
 * để phát được ngay cả khi chủ kênh tắt cho phép nhúng (playableInEmbed = false).
 */
export async function fetchPlayerStreams(videoId) {
  const clients = [
    {
      ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)',
      headers: { 'X-YouTube-Client-Name': '5', 'X-YouTube-Client-Version': '20.10.4' },
      ctx: { client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'vi', gl: 'VN' } }
    },
    {
      ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
      headers: { 'X-YouTube-Client-Name': '3', 'X-YouTube-Client-Version': '20.10.38' },
      ctx: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, hl: 'vi', gl: 'VN' } }
    }
  ];

  for (const c of clients) {
    try {
      const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json', 'User-Agent': c.ua }, c.headers),
        body: JSON.stringify({ context: c.ctx, videoId, contentCheckOk: true, racyCheckOk: true })
      });
      if (!r.ok) continue;
      const d = await r.json();
      const ps = d.playabilityStatus || {};
      const sd = d.streamingData || {};
      const playableInEmbed = ps.playableInEmbed !== false;

      const muxed = (sd.formats || [])
        .filter((f) => f.url && (f.mimeType || '').includes('video/mp4'))
        .map((f) => ({
          itag: f.itag,
          quality: f.qualityLabel || `${f.height || 360}p`,
          height: Number(f.height || 0),
          url: `/api/proxy?u=${encodeURIComponent(f.url)}`
        }))
        .sort((a, b) => b.height - a.height);

      const adapts = (sd.adaptiveFormats || []).filter((f) => f.url);
      // Ưu tiên H.264 (avc1) MP4 để 100% trình duyệt & thiết bị phát mượt giải mã GPU
      const byHeight = new Map();
      for (const f of adapts) {
        const mt = f.mimeType || '';
        if (!mt.startsWith('video/mp4') || !mt.includes('avc1')) continue;
        const h = Number(f.height || 0);
        if (h < 240 || h > 1080) continue;
        const prev = byHeight.get(h);
        if (!prev || Number(f.fps || 30) > prev.fps) {
          byHeight.set(h, {
            itag: f.itag,
            quality: f.qualityLabel || `${h}p`,
            height: h,
            fps: Number(f.fps || 30),
            url: `/api/proxy?u=${encodeURIComponent(f.url)}`
          });
        }
      }
      const videos = Array.from(byHeight.values()).sort((a, b) => b.height - a.height);

      const audios = adapts
        .filter((f) => (f.mimeType || '').startsWith('audio/mp4'))
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      const audio = audios[0] ? `/api/proxy?u=${encodeURIComponent(audios[0].url)}` : '';

      const hls = sd.hlsManifestUrl ? `/api/proxy?u=${encodeURIComponent(sd.hlsManifestUrl)}` : '';

      if (muxed.length || (videos.length && audio) || hls) {
        return {
          ok: true,
          playableInEmbed,
          muxed,
          videos,
          audio,
          hls
        };
      }
      if (ps.status === 'OK') {
        return { ok: false, playableInEmbed, muxed: [], videos: [], audio: '', hls: '' };
      }
    } catch (_) {}
  }
  return { ok: false, playableInEmbed: true, muxed: [], videos: [], audio: '', hls: '' };
}
