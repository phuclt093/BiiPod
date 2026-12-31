import {
  callInnertube,
  extractShorts,
  encodeYoutubeSearchParams,
  extractChannelId,
  extractVideoId,
  extractVideosFromInnertube,
  jsonResponse
} from './_innertube.js';
import { biliHome } from './_bilibili.js';

async function availableLists(tasks, excluded) {
  const lists = [];
  const ids = new Set();
  let timer;
  let finish;
  const enough = new Promise(resolve => { finish = resolve; });
  const all = Promise.allSettled(tasks.map(async (task, i) => {
    const list = await task;
    lists[i] = list;
    if (!excluded || timer) return;
    for (const item of list) if (item.id && !excluded.has(item.id)) ids.add(item.id);
    // Chờ thêm một chút để trộn các nguồn gần nhau, kể cả đề xuất cá nhân.
    if (ids.size >= 12) timer = setTimeout(finish, 350);
  }));
  await Promise.race([all, enough]);
  clearTimeout(timer);
  const ready = lists.filter(Boolean);
  if (!ready.length) throw new Error('Không tải được đề xuất YouTube');
  return ready;
}

const CATEGORY_POOLS = {
  all: [
    'vlog giải trí việt nam mới nhất',
    'nhạc việt mới ra mắt tuần này',
    'show thực tế hài hước việt nam mới',
    'ẩm thực du lịch khám phá việt nam',
    'podcast tâm sự đời sống hay',
    'review công nghệ game mới nổi',
    'highlights thể thao bóng đá mới nhất',
    'phim ngắn drama việt nam mới'
  ],
  music: [
    'MV nhạc trẻ việt nam mới ra mắt',
    'nhạc ballad acoustic chill việt nam mới',
    'rap việt hiphop mới nhất',
    'nhạc remix lofi chill học tập',
    'live session nhạc việt hay nhất',
    'top nhạc thịnh hành tuần này việt nam'
  ],
  gaming: [
    'gaming việt nam mới nhất',
    'liên quân liên minh huyền thoại highlight mới',
    'minecraft sinh tồn việt nam tập mới',
    'game kinh dị hài hước streamer việt',
    'valorant cs2 pubg highlight việt nam',
    'review game mới ra mắt hấp dẫn'
  ],
  tech: [
    'review điện thoại laptop mới nhất việt nam',
    'tin công nghệ AI mới nhất tuần này',
    'lập trình phần mềm thủ thuật máy tính',
    'đánh giá thiết bị công nghệ đồ chơi hi-tech',
    'so sánh smartphone flagship mới ra mắt',
    'hướng dẫn tự build pc setup góc làm việc'
  ],
  movies: [
    'review phim hay mới nhất tuần này',
    'tóm tắt phim hành động kinh dị hấp dẫn',
    'trailer phim chiếu rạp mới nhất vietsub',
    'phân tích phim anime mới nổi',
    'hậu trường phim điện ảnh giải trí',
    'series phim ngắn hài hước việt nam'
  ],
  news: [
    'tin tức thời sự việt nam mới nhất hôm nay',
    'bản tin kinh tế tài chính chứng khoán mới',
    'tin tức thế giới nổi bật tuần này',
    'chuyển động 24h tin nóng mới nhất',
    'phóng sự xã hội đời sống việt nam'
  ],
  edu: [
    'kiến thức thú vị khoa học vũ trụ tiếng việt',
    'lịch sử thế giới việt nam hấp dẫn',
    'tài chính cá nhân phát triển bản thân',
    'học tiếng anh giao tiếp hiệu quả',
    'giải mã bí ẩn tâm lý học thú vị',
    'kỹ năng sống mẹo hay cuộc sống'
  ]
};

const LIVE_QUERIES = {
  all: ['trực tiếp việt nam', 'livestream trò chuyện giải trí việt nam', 'nhạc trực tiếp 24/7'],
  music: ['nhạc chill trực tiếp việt nam', 'lofi hip hop radio live', 'nhạc acoustic live 24/7'],
  gaming: ['livestream game việt nam', 'trực tiếp liên quân lol valorant', 'streamer việt nam live'],
  tech: ['công nghệ trực tiếp', 'coding live stream'],
  movies: ['phim trực tiếp việt nam', 'hoạt hình trực tiếp 24/7'],
  news: ['thời sự trực tiếp việt nam', 'tin tức trực tiếp 24h'],
  edu: ['học tiếng anh trực tiếp', 'study with me live']
};

const CHANNEL_QUERIES = {
  all: ['việt nam official', 'vlog giải trí việt nam', 'streamer việt nam'],
  music: ['nhạc việt official', 'ca sĩ việt nam official'],
  gaming: ['gaming việt nam', 'esports việt nam'],
  tech: ['công nghệ review việt nam', 'lập trình việt nam'],
  movies: ['review phim việt nam', 'anime việt nam'],
  news: ['tin tức truyền hình việt nam', 'báo chí việt nam'],
  edu: ['kiến thức khoa học việt nam', 'podcast giáo dục việt nam']
};

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickFrom(arr, seed, count) {
  if (!arr || !arr.length) return [];
  const copy = arr.slice();
  let s = seed >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const cat = (url.searchParams.get('cat') || 'all').toLowerCase();
    const upload = (url.searchParams.get('upload') || '').trim();
    const type = (url.searchParams.get('type') || '').trim();
    const duration = (url.searchParams.get('duration') || '').trim();
    const sort = (url.searchParams.get('sort') || '').trim();
    const nonce = (url.searchParams.get('nonce') || String(Math.floor(Date.now() / 60000))).trim();

    // Tín hiệu cá nhân hóa riêng tư gửi từ trình duyệt người dùng (không lưu trên server)
    const videoSeeds = (url.searchParams.get('seeds') || '')
      .split(',')
      .map((x) => extractVideoId(x))
      .filter(Boolean)
      .slice(0, 3);
    const channelSeeds = (url.searchParams.get('ch') || '')
      .split(',')
      .map((x) => extractChannelId(x))
      .filter(Boolean)
      .slice(0, 2);
    const topicHint = (url.searchParams.get('topic') || '').trim().slice(0, 60);
    const excludeSet = new Set(
      (url.searchParams.get('exclude') || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    );

    if (cat === 'bilibili') {
      const biliCookie = context.request.headers.get('X-Bili-Cookie') || '';
      const items = await biliHome(nonce, excludeSet, 28, biliCookie);
      return jsonResponse({
        ok: true,
        category: 'bilibili',
        source: 'bilibili',
        personalized: Boolean(biliCookie),
        nonce,
        items
      }, 200, 0);
    }
    // Loại luôn các video seed đã xem khỏi kết quả đề xuất
    for (const sid of videoSeeds) excludeSet.add(sid);

    const seedNum = hashSeed(`${cat}|${nonce}|${videoSeeds.join(',')}`);
    const hasExplicitFilter = Boolean(upload || type || duration || sort);

    // Chế độ có bộ lọc cụ thể (vd: Trực tiếp, Kênh, Playlist, Hôm nay, >20 phút...)
    if (hasExplicitFilter) {
      const poolMap = type === 'live' ? LIVE_QUERIES : (type === 'channel' ? CHANNEL_QUERIES : CATEGORY_POOLS);
      const pool = poolMap[cat] || poolMap.all;
      const queries = pickFrom(pool, seedNum, 2);
      const sp = encodeYoutubeSearchParams({ upload, type, duration, sort });

      const lists = await availableLists(queries.map(async query => {
        const payload = { query };
        if (sp) payload.params = sp;
        const data = await callInnertube('search', payload);
        if (type === 'shorts') return extractShorts(data, 18);
        const results = extractVideosFromInnertube(data, 18);
        return type === 'live' ? results.filter(item => item.isLive) : results;
      }));

      const items = [];
      const seen = new Set(excludeSet);
      const maxL = Math.max(...lists.map((a) => a.length), 0);
      for (let i = 0; i < maxL && items.length < 28; i++) {
        for (const list of lists) {
          const it = list[i];
          if (it && !seen.has(it.id)) {
            seen.add(it.id);
            items.push(it);
          }
        }
      }
      return jsonResponse({
        ok: true,
        category: cat,
        personalized: false,
        filters: { upload, type, duration, sort },
        items
      }, 200, 0);
    }

    // Chế độ Khám phá thông minh (giống Trang chủ YouTube):
    // Kết hợp đa nguồn: (1) Đề xuất AI từ video đã xem/thích, (2) Video mới từ kênh đăng ký,
    // (3) Chủ đề tìm kiếm gần đây, (4) Video mới tuần này xoay vòng theo danh mục!
    const tasks = [];
    const pool = CATEGORY_POOLS[cat] || CATEGORY_POOLS.all;
    const pickedQueries = pickFrom(pool, seedNum, cat === 'all' ? 2 : 2);
    const spFreshWeek = encodeYoutubeSearchParams({ upload: 'week' });
    const spFreshMonth = encodeYoutubeSearchParams({ upload: 'month' });

    // Nếu đang ở tab "Thịnh hành / Tất cả" và người dùng có lịch sử/kênh đăng ký → trộn đề xuất cá nhân hóa!
    let personalized = false;
    if (cat === 'all') {
      for (const vid of pickFrom(videoSeeds, seedNum + 7, 2)) {
        personalized = true;
        tasks.push(
          callInnertube('next', { videoId: vid })
            .then((d) => extractVideosFromInnertube(d, 12).filter((x) => !x.isPlaylist && !x.isChannel))
        );
      }
      for (const cid of pickFrom(channelSeeds, seedNum + 13, 1)) {
        personalized = true;
        tasks.push(
          callInnertube('browse', { browseId: 'VLUU' + cid.slice(2) })
            .then((d) => extractVideosFromInnertube(d, 6).filter((x) => !x.isPlaylist && !x.isChannel))
        );
      }
      if (topicHint) {
        personalized = true;
        tasks.push(
          callInnertube('search', { query: topicHint, params: spFreshMonth })
            .then((d) => extractVideosFromInnertube(d, 10).filter((x) => !x.isChannel))
        );
      }
    }

    // Luôn bổ sung các nguồn mới nhất tuần này theo danh mục để nội dung luôn tươi mới
    for (let idx = 0; idx < pickedQueries.length; idx++) {
      const q = pickedQueries[idx];
      const spUse = idx === 0 ? spFreshWeek : spFreshMonth;
      tasks.push(
        callInnertube('search', { query: q, params: spUse })
          .then((d) => extractVideosFromInnertube(d, 14).filter((x) => !x.isChannel))
      );
    }

    const buckets = await availableLists(tasks, excludeSet);

    // Trộn xen kẽ (interleave) để cân bằng giữa đề xuất cá nhân + khám phá mới, lọc bỏ video đã xem
    const merged = [];
    const seen = new Set(excludeSet);
    const maxLen = Math.max(...buckets.map((b) => b.length), 0);
    for (let i = 0; i < maxLen && merged.length < 28; i++) {
      for (const b of buckets) {
        const it = b[i];
        if (it && !seen.has(it.id)) {
          seen.add(it.id);
          merged.push(it);
          if (merged.length >= 28) break;
        }
      }
    }

    // Fallback nếu lọc exclude quá chặt
    if (merged.length < 8) {
      const fallbackSeen = new Set(merged.map((x) => x.id));
      for (const b of buckets) {
        for (const it of b) {
          if (it && !fallbackSeen.has(it.id)) {
            fallbackSeen.add(it.id);
            merged.push(it);
            if (merged.length >= 20) break;
          }
        }
      }
    }

    return jsonResponse({
      ok: true,
      category: cat,
      personalized,
      nonce,
      items: merged
    }, 200, 0);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err), items: [] }, 502, 0);
  }
}
