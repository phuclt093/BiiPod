import {
  callInnertube,
  extractShorts,
  publicYoutubeData,
  encodeYoutubeSearchParams,
  extractChannelId,
  extractVideosFromInnertube,
  jsonResponse
} from './_innertube.js';

const TAB_PARAMS = {
  videos: 'EgZ2aWRlb3PyBgQKAjoA',
  live: 'EgdzdHJlYW1z8gYECgJ6AA',
  playlists: 'EglwbGF5bGlzdHPyBgQKAkIA'
};

function parseChannelMeta(browseData, fallbackId, fallbackName) {
  const meta = browseData?.metadata?.channelMetadataRenderer || {};
  const ph = browseData?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel || {};
  const rows = ph?.metadata?.contentMetadataViewModel?.metadataRows || [];
  let handle = '';
  let subscribers = '';
  let videoCount = '';
  for (const r of rows) {
    for (const p of (r?.metadataParts || [])) {
      const txt = p?.text?.content || '';
      if (!txt) continue;
      if (txt.startsWith('@') && !handle) handle = txt;
      else if (/đăng ký|subscriber/i.test(txt) && !subscribers) subscribers = txt;
      else if (/video/i.test(txt) && !videoCount) videoCount = txt;
    }
  }
  const avatarSources = meta?.avatar?.thumbnails || [];
  const avatar = avatarSources.length ? (avatarSources[avatarSources.length - 1]?.url || '') : '';
  return {
    id: meta.externalId || fallbackId || '',
    name: meta.title || fallbackName || 'Kênh YouTube',
    handle,
    subscribers,
    videoCount,
    avatar,
    description: (meta.description || '').slice(0, 600)
  };
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);

    // Batch mode cho tab "Kênh đăng ký": ?ids=UC...,UC...
    const idsParam = (url.searchParams.get('ids') || '').trim();
    if (idsParam) {
      const ids = idsParam
        .split(',')
        .map((x) => extractChannelId(x))
        .filter(Boolean)
        .slice(0, 8);
      if (!ids.length) return jsonResponse({ ok: true, items: [] }, 200, 60);

      const perChannel = await Promise.all(
        ids.map(async (cid) => {
          try {
            const uu = await callInnertube('browse', { browseId: 'VLUU' + cid.slice(2) });
            return extractVideosFromInnertube(uu, 6).map((v) => ({
              ...v,
              channelId: v.channelId || cid
            }));
          } catch (_) {
            return [];
          }
        })
      );

      // Interleave round-robin để mỗi kênh đăng ký đều xuất hiện đều đặn trên đầu
      const merged = [];
      const seen = new Set();
      const maxLen = Math.max(...perChannel.map((a) => a.length), 0);
      for (let i = 0; i < maxLen; i++) {
        for (const list of perChannel) {
          const item = list[i];
          if (item && !seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
      }
      return jsonResponse({ ok: true, items: merged.slice(0, 36) }, 200, 120);
    }

    // Single channel page: ?id=UC... hoặc ?q=TenKenh
    let channelId = extractChannelId(url.searchParams.get('id') || '');
    const queryName = (url.searchParams.get('q') || '').trim();
    const tab = (url.searchParams.get('tab') || 'all').trim();

    if (!channelId && queryName) {
      const sp = encodeYoutubeSearchParams({ type: 'channel' });
      const sRaw = await callInnertube('search', { query: queryName, params: sp });
      const found = extractVideosFromInnertube(sRaw, 5).find((x) => x.isChannel);
      if (found) channelId = found.channelId || found.id;
    }

    if (!channelId) {
      return jsonResponse({ ok: false, error: 'Không tìm thấy mã kênh hợp lệ.' }, 400, 0);
    }

    if (tab === 'shorts') {
      const data = await publicYoutubeData(`https://www.youtube.com/channel/${channelId}/shorts?hl=vi&gl=VN`);
      const tabs = data.contents?.twoColumnBrowseResultsRenderer?.tabs;
      if (!Array.isArray(tabs)) throw new Error('Không tải được trang Shorts của kênh.');
      const channel = parseChannelMeta(data, channelId, queryName);
      const selected = tabs.find(t => t.tabRenderer?.selected)?.tabRenderer;
      const path = selected?.endpoint?.commandMetadata?.webCommandMetadata?.url || '';
      const isShorts = /\/shorts(?:[/?]|$)/.test(path) || selected?.title === 'Shorts';
      const items = isShorts ? extractShorts(selected.content).map(item => ({
        ...item, author: channel.name, channelId: channel.id
      })) : [];
      return jsonResponse({ok:true, channel, tab, items}, 200, 120);
    }

    const browseParams = TAB_PARAMS[tab] || TAB_PARAMS.videos;
    const [browseData, uploadsData] = await Promise.all([
      callInnertube('browse', { browseId: channelId, params: browseParams }),
      (tab === 'all' || tab === 'videos')
        ? callInnertube('browse', { browseId: 'VLUU' + channelId.slice(2) }).catch(() => null)
        : Promise.resolve(null)
    ]);

    const channel = parseChannelMeta(browseData, channelId, queryName);
    let items = [];

    if (tab === 'all') {
      // Ưu tiên danh sách uploads tổng (bao gồm cả Video, Livestream & Shorts) + bổ sung từ tab Videos
      const fromUploads = uploadsData ? extractVideosFromInnertube(uploadsData, 28) : [];
      const fromTab = extractVideosFromInnertube(browseData, 28);
      const seen = new Set();
      for (const it of [...fromUploads, ...fromTab]) {
        if (!it.isChannel && !seen.has(it.id)) {
          seen.add(it.id);
          items.push(it);
        }
      }
    } else if (tab === 'playlists') {
      items = extractVideosFromInnertube(browseData, 28).filter((x) => x.isPlaylist);
    } else {
      items = extractVideosFromInnertube(browseData, 28).filter((x) => !x.isChannel && !x.isPlaylist);
      if (!items.length && tab === 'videos' && uploadsData) {
        items = extractVideosFromInnertube(uploadsData, 28).filter((x) => !x.isChannel && !x.isPlaylist);
      }
    }

    items = items.slice(0, 30).map((it) => ({
      ...it,
      author: it.author || channel.name,
      channelId: it.channelId || channel.id
    }));

    return jsonResponse({ ok: true, channel, tab, items }, 200, 120);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, 0);
  }
}
