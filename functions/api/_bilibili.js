/* BiiPod Bilibili.tv Source (vi_VN) — Đồng bộ với BiiPod Android TV (BilibiliSource.kt)
 * Hỗ trợ: Home Anime/UGC xoay vòng, Tìm kiếm, Phát trực tiếp H.264 + AAC qua /api/proxy?src=bili&u=...
 */

const BILI_API = 'https://api.bilibili.tv/intl/gateway';
export const BILI_REFERER = 'https://www.bilibili.tv/vi/';
export const BILI_ORIGIN = 'https://www.bilibili.tv';
export const BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HOME_KEYWORD_POOL = [
  'anime',
  'hoạt hình trung quốc',
  'tu tiên',
  'hành động',
  'anime vietsub',
  'one piece',
  'naruto',
  'hài hước anime',
  'review anime',
  'nhạc anime'
];

export function isBiliId(raw) {
  return /^bili_(v|p)_[0-9_]+$/.test(String(raw || '').trim());
}

export function extractBiliId(raw) {
  const s = String(raw || '').trim();
  if (isBiliId(s)) return s;
  try {
    const u = new URL(s);
    if (!/bilibili\.tv$/i.test(u.hostname)) return '';
    const m = u.pathname.match(/\/(video|play)\/(\d+)(?:\/(\d+))?/);
    if (m) {
      const kind = m[1];
      const a = m[2];
      const b = m[3];
      if (kind === 'video') return `bili_v_${a}`;
      return b ? `bili_p_${a}_${b}` : `bili_p_${a}`;
    }
  } catch (_) {}
  return '';
}

function cleanHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, '').trim();
}

function normalizeImg(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('http://')) return 'https://' + s.slice(7);
  return s;
}

function strField(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === 'string' || typeof v === 'number') {
      const s = String(v).trim();
      if (s && s !== 'null') return s;
    }
  }
  return '';
}

function digitsField(obj, keys) {
  const s = strField(obj, keys);
  return s && /^\d+$/.test(s) ? s : '';
}

export function normalizeBiliCookie(raw) {
  const s = String(raw || '').replace(/[\r\n]+/g, ' ').trim();
  if (!s) return '';
  // Nếu người dùng chỉ dán trực tiếp giá trị SESSDATA (không có dấu '=')
  if (!s.includes('=')) {
    if (s.length < 12) return '';
    return `SESSDATA=${s}`;
  }
  const allowed = new Set(['SESSDATA', 'DedeUserID', 'DedeUserID__ckMd5', 'bili_jct', 'sid', 'bstar-web-lang']);
  const kept = [];
  let hasSess = false;
  for (const part of s.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k || !v) continue;
    if (allowed.has(k)) {
      kept.push(`${k}=${v}`);
      if (k === 'SESSDATA') hasSess = true;
    }
  }
  return hasSess ? kept.join('; ') : '';
}

async function biliGet(path, params = {}, cookie = '') {
  const u = new URL(BILI_API + path);
  u.searchParams.set('s_locale', 'vi_VN');
  u.searchParams.set('platform', 'web');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v) !== '') {
      u.searchParams.set(k, String(v));
    }
  }
  const headers = {
    'User-Agent': BILI_UA,
    'Accept': 'application/json',
    'Referer': BILI_REFERER,
    'Origin': BILI_ORIGIN
  };
  const cleanCookie = normalizeBiliCookie(cookie);
  if (cleanCookie) headers.Cookie = cleanCookie;

  const resp = await fetch(u.toString(), { headers });
  if (!resp.ok) return null;
  const raw = (await resp.text()).replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  const obj = JSON.parse(raw);
  if (obj && typeof obj.code === 'number' && obj.code !== 0) return null;
  return obj;
}

export async function fetchBiliUser(cookie) {
  const cleanCookie = normalizeBiliCookie(cookie);
  if (!cleanCookie) return null;
  const obj = await biliGet('/web/v2/user', {}, cleanCookie).catch(() => null);
  const d = obj?.data;
  if (!d || !d.is_login) return null;
  const vip = d.vip_info || {};
  const isVip = Number(vip.status || 0) === 1 || Number(vip.type || 0) > 0;
  return {
    isLogin: true,
    mid: String(d.mid || ''),
    nickname: cleanHtml(d.nickname || d.uname || 'Thành viên Bilibili'),
    avatar: normalizeImg(d.avatar || d.face || ''),
    sign: cleanHtml(d.sign || ''),
    isVip,
    vipLabel: isVip ? (cleanHtml(vip.label?.text || '') || 'Bilibili Premium / VIP') : 'Thành viên Bilibili'
  };
}

function mapBiliItem(n) {
  if (!n || typeof n !== 'object') return null;
  const title = cleanHtml(strField(n, ['title', 'title_display', 'long_title_display', 'name']));
  const cover = normalizeImg(strField(n, ['cover', 'horizontal_cover', 'vertical_cover', 'pic', 'thumbnail']));
  if (!title || !cover) return null;

  const season = digitsField(n, ['season_id']);
  const ep = digitsField(n, ['episode_id', 'ep_id']);
  const aid = digitsField(n, ['aid', 'av_id']);

  let id = '';
  if (season && ep) id = `bili_p_${season}_${ep}`;
  else if (season) id = `bili_p_${season}`;
  else if (aid) id = `bili_v_${aid}`;

  if (!id) {
    const link = strField(n, ['url', 'link', 'jump_url']);
    const m = link.match(/\/(video|play)\/(\d+)(?:\/(\d+))?/);
    if (m) {
      id = m[1] === 'video' ? `bili_v_${m[2]}` : (m[3] ? `bili_p_${m[2]}_${m[3]}` : `bili_p_${m[2]}`);
    }
  }
  if (!id) return null;

  const author = cleanHtml(strField(n, ['author', 'author_name', 'uploader', 'up_name'])) || 'Bilibili';
  const views = cleanHtml(strField(n, ['view', 'index_show', 'styles', 'play']));
  const duration = cleanHtml(strField(n, ['duration', 'duration_text', 'duration_display']));

  return {
    id,
    title,
    author,
    duration,
    views,
    published: '',
    source: 'bilibili',
    isLive: false,
    isPlaylist: false,
    isChannel: false,
    thumb: cover
  };
}

function collectBiliItems(root, limit = 28) {
  const out = [];
  const seen = new Set();
  const stack = [root];
  let guard = 0;

  while (stack.length && out.length < limit && guard++ < 25000) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (let i = cur.length - 1; i >= 0; i--) {
        if (cur[i] && typeof cur[i] === 'object') stack.push(cur[i]);
      }
      continue;
    }
    const item = mapBiliItem(cur);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    } else {
      const vals = Object.values(cur);
      for (let i = vals.length - 1; i >= 0; i--) {
        if (vals[i] && typeof vals[i] === 'object') stack.push(vals[i]);
      }
    }
  }
  return out;
}

function pickKeywords(nonce, count) {
  let s = 2166136261;
  const str = String(nonce || 'bili');
  for (let i = 0; i < str.length; i++) {
    s ^= str.charCodeAt(i);
    s = Math.imul(s, 16777619);
  }
  const arr = HOME_KEYWORD_POOL.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(count, arr.length));
}

export async function biliSearch(keyword, limit = 28, cookie = '') {
  const clean = String(keyword || '').trim();
  if (!clean) return [];
  let obj = await biliGet('/web/v2/search_v2', { keyword: clean, pn: 1, ps: limit }, cookie);
  if (!obj) obj = await biliGet('/web/v2/search_result', { keyword: clean, pn: 1, ps: limit }, cookie);
  if (!obj) throw new Error('Bilibili không phản hồi hợp lệ');
  return collectBiliItems(obj.data || obj, limit);
}

export async function biliHome(nonce = '', excludeSet = new Set(), limit = 28, cookie = '') {
  const kws = pickKeywords(nonce, 3);
  const responses = await Promise.allSettled([
    biliGet('/web/v2/home/timeline', {}, cookie).then((o) => (o ? collectBiliItems(o.data || o, 18) : null)),
    ...kws.map((kw) => biliSearch(kw, 12, cookie))
  ]);
  const lists = responses.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value);
  if (!lists.length) throw new Error('Không tải được đề xuất Bilibili');

  const out = [];
  const seen = new Set(excludeSet);
  const maxLen = Math.max(...lists.map((a) => a.length), 0);
  for (let i = 0; i < maxLen && out.length < limit; i++) {
    for (const l of lists) {
      const it = l[i];
      if (it && !seen.has(it.id)) {
        seen.add(it.id);
        out.push(it);
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}

function parseBiliHeight(desc, quality) {
  const m = String(desc || '').match(/(\d{3,4})/);
  if (m) {
    const h = Number(m[1]);
    if (h >= 144 && h <= 2160) return h;
  }
  if (quality >= 80) return 1080;
  if (quality >= 64) return 720;
  if (quality >= 32) return 480;
  if (quality >= 16) return 360;
  return 240;
}

async function resolveSeasonEpisodes(seasonId, cookie = '') {
  const obj = await biliGet('/web/v2/ogv/play/episodes', { season_id: seasonId }, cookie)
    || await biliGet('/web/v2/ogv/view/app/season', { season_id: seasonId }, cookie);
  if (!obj) return [];

  const eps = [];
  const seen = new Set();
  const stack = [obj.data || obj];
  let guard = 0;
  while (stack.length && eps.length < 60 && guard++ < 8000) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (let i = cur.length - 1; i >= 0; i--) {
        if (cur[i] && typeof cur[i] === 'object') stack.push(cur[i]);
      }
      continue;
    }
    const epId = digitsField(cur, ['episode_id', 'ep_id']);
    if (epId && !seen.has(epId)) {
      seen.add(epId);
      const t = cleanHtml(strField(cur, ['long_title_display', 'title_display', 'title'])) || `Tập ${eps.length + 1}`;
      const cover = normalizeImg(strField(cur, ['cover', 'horizontal_cover', 'thumbnail']));
      eps.push({
        id: `bili_p_${seasonId}_${epId}`,
        epId,
        title: t,
        author: 'Bilibili Anime',
        source: 'bilibili',
        thumb: cover
      });
    } else {
      const vals = Object.values(cur);
      for (let i = vals.length - 1; i >= 0; i--) {
        if (vals[i] && typeof vals[i] === 'object') stack.push(vals[i]);
      }
    }
  }
  return eps;
}

export async function fetchBiliVideo(biliId, cookie = '', includeRelated = true, part = '') {
  const cleanCookie = normalizeBiliCookie(cookie);
  const params = { qn: cleanCookie ? '112' : '80', type: '0', device: 'wap', tf: '0' };
  const onlyPlay = part === 'play';
  const onlyDetails = part === 'details';
  let playRequest;
  let episodes = [];
  let resolvedTitle = '';
  let resolvedAuthor = 'Bilibili';
  let resolvedDesc = '';
  let resolvedThumb = '';

  if (biliId.startsWith('bili_v_')) {
    const aid = biliId.slice('bili_v_'.length);
    params.aid = aid;
    if (!onlyDetails) playRequest = biliGet('/web/playurl', params, cleanCookie).catch(() => null);
    const detail = onlyPlay ? null : await biliGet('/web/v2/ugc/detail', { aid }, cleanCookie).catch(() => null);
    const d = detail?.data || {};
    if (d.title) resolvedTitle = cleanHtml(d.title);
    if (d.author?.name || d.author_name) resolvedAuthor = cleanHtml(d.author?.name || d.author_name);
    if (d.desc || d.description) resolvedDesc = cleanHtml(d.desc || d.description);
    if (d.cover) resolvedThumb = normalizeImg(d.cover);
  } else if (biliId.startsWith('bili_p_')) {
    const parts = biliId.slice('bili_p_'.length).split('_');
    const seasonId = parts[0] || '';
    let epId = parts[1] || '';
    if (epId && !onlyDetails) playRequest = biliGet('/web/playurl', { ...params, ep_id: epId }, cleanCookie).catch(() => null);
    if (seasonId && (!onlyPlay || !epId)) {
      episodes = await resolveSeasonEpisodes(seasonId, cleanCookie).catch(() => []);
      if (!epId && episodes.length) {
        epId = episodes[0].epId;
        resolvedTitle = episodes[0].title;
        resolvedThumb = episodes[0].thumb || '';
      } else if (epId && episodes.length) {
        const match = episodes.find((e) => e.epId === epId);
        if (match) {
          resolvedTitle = match.title;
          resolvedThumb = match.thumb || '';
        }
      }
    }
    if (!epId) {
      return {
        ok: false,
        error: 'Không tìm thấy tập phát miễn phí cho phim Bilibili này (hãy đăng nhập Bilibili trong mục Tài khoản để mở thêm tập).'
      };
    }
    params.ep_id = epId;
  } else {
    return { ok: false, error: 'Mã video Bilibili không hợp lệ.' };
  }

  if (onlyDetails) {
    return {
      ok: true,
      video: { id: biliId, title: resolvedTitle, author: resolvedAuthor, description: resolvedDesc, thumb: resolvedThumb },
      related: episodes.length > 1 ? episodes : []
    };
  }

  const [puObj, related] = await Promise.all([
    playRequest || biliGet('/web/playurl', params, cleanCookie).catch(() => null),
    includeRelated && episodes.length < 2 ? biliHome(biliId, new Set([biliId]), 16, cleanCookie).catch(() => []) : []
  ]);

  const playurl = puObj?.data?.playurl;
  const byHeight = new Map();

  for (const elem of (playurl?.video || [])) {
    const res = elem?.video_resource;
    const rawUrl = res?.url || res?.backup_url?.[0] || '';
    if (!rawUrl) continue;
    const info = elem?.stream_info || {};
    const q = Number(res?.quality || info?.quality || 32);
    const desc = String(info?.desc_words || '');
    const height = parseBiliHeight(desc, q);
    const codecId = Number(res?.codec_id || 7);
    // Ưu tiên H.264 (codec_id=7) để tương thích 100% trình duyệt (Chrome/Firefox/Safari/WebKit)
    const isH264 = codecId === 7;
    const existing = byHeight.get(height);
    if (!existing || (isH264 && !existing.isH264)) {
      byHeight.set(height, {
        height,
        quality: desc || `${height}p`,
        isH264,
        url: `/api/proxy?src=bili&u=${encodeURIComponent(rawUrl)}`
      });
    }
  }

  const videos = [...byHeight.values()]
    .sort((a, b) => b.height - a.height)
    .map(({ height, quality, url }) => ({ height, quality, url }));

  const audios = (playurl?.audio_resource || [])
    .map((a) => ({
      url: a?.url || a?.backup_url?.[0] || '',
      bw: Number(a?.bandwidth || 0)
    }))
    .filter((a) => a.url)
    .sort((a, b) => b.bw - a.bw);

  const audioUrl = audios[0] ? `/api/proxy?src=bili&u=${encodeURIComponent(audios[0].url)}` : '';

  const streamsOk = videos.length > 0;
  const webUrl = biliId.startsWith('bili_v_')
    ? `https://www.bilibili.tv/vi/video/${biliId.slice('bili_v_'.length)}`
    : `https://www.bilibili.tv/vi/play/${biliId.slice('bili_p_'.length).replace('_', '/')}`;

  return {
    ok: true,
    video: {
      id: biliId,
      title: resolvedTitle,
      author: resolvedAuthor !== 'Bilibili' ? resolvedAuthor : '',
      channelId: '',
      subscribers: 'Nguồn Bilibili.tv',
      views: '',
      published: '',
      description: resolvedDesc || (streamsOk ? '' : 'Video Bilibili này có thể yêu cầu tài khoản VIP hoặc bị giới hạn khu vực.'),
      playableInEmbed: false,
      source: 'bilibili',
      webUrl,
      thumb: resolvedThumb
    },
    streams: {
      ok: streamsOk,
      playableInEmbed: false,
      source: 'bilibili',
      error: streamsOk ? '' : 'Bilibili.tv không trả về luồng phát miễn phí (có thể yêu cầu VIP hoặc khóa khu vực).',
      muxed: [],
      videos,
      audio: audioUrl
    },
    episodes,
    related: episodes.length > 1 ? episodes : related
  };
}
