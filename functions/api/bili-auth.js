import { jsonResponse } from './_innertube.js';
import {
  BILI_ORIGIN,
  BILI_REFERER,
  BILI_UA,
  fetchBiliUser,
  normalizeBiliCookie
} from './_bilibili.js';

const PASSPORT_QR_BASE = 'https://passport.bilibili.tv/x/intl/passport-login/qrcode';

const PASSPORT_HEADERS = {
  'User-Agent': BILI_UA,
  'Accept': 'application/json',
  'Referer': BILI_REFERER,
  'Origin': BILI_ORIGIN
};

function extractCookiesFromResponse(resp) {
  const pairs = [];
  let rawList = [];
  if (typeof resp.headers.getSetCookie === 'function') {
    rawList = resp.headers.getSetCookie();
  } else {
    const single = resp.headers.get('set-cookie');
    if (single) rawList = single.split(/,(?=\s*[A-Za-z0-9_-]+=)/);
  }
  for (const sc of rawList) {
    const first = String(sc || '').split(';')[0].trim();
    if (first && first.includes('=')) pairs.push(first);
  }
  return pairs;
}

function mergeCookiePairs(lists) {
  const map = new Map();
  for (const raw of lists) {
    for (const part of String(raw || '').split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) map.set(k, v);
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

export async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const action = (url.searchParams.get('action') || '').trim().toLowerCase();

    // 1. Tạo mã QR đăng nhập Bilibili.tv chính chủ
    if (action === 'qr') {
      const r = await fetch(`${PASSPORT_QR_BASE}/auth/url?s_locale=vi_VN&platform=web`, {
        headers: PASSPORT_HEADERS
      });
      const d = await r.json();
      const qrUrl = d?.data?.qr_url || '';
      if (!r.ok || d?.code !== 0 || !qrUrl) {
        return jsonResponse({ ok: false, error: 'Không tạo được mã QR Bilibili lúc này.' }, 502, 0);
      }
      const ticket = new URL(qrUrl).searchParams.get('ticket') || '';
      return jsonResponse({ ok: true, qrUrl, ticket }, 200, 0);
    }

    // 2. Kiểm tra trạng thái quét mã QR (poll)
    if (action === 'poll') {
      const ticket = (url.searchParams.get('ticket') || '').trim();
      if (!ticket) return jsonResponse({ ok: false, error: 'Thiếu mã ticket QR.' }, 400, 0);

      const r = await fetch(
        `${PASSPORT_QR_BASE}/auth/fetch?s_locale=vi_VN&platform=web&ticket=${encodeURIComponent(ticket)}`,
        { headers: PASSPORT_HEADERS }
      );
      const d = await r.json().catch(() => ({}));
      const code = Number(d?.code);

      if (code === 10018101) {
        return jsonResponse({ ok: true, status: 'waiting', message: 'Mở app Bilibili trên điện thoại và quét mã QR…' }, 200, 0);
      }
      if (code === 10018102) {
        return jsonResponse({ ok: true, status: 'scanned', message: 'Đã quét mã! Hãy bấm Xác nhận đăng nhập trên điện thoại.' }, 200, 0);
      }
      if (code === 10018100) {
        return jsonResponse({ ok: true, status: 'expired', message: 'Mã QR đã hết hạn. Bấm Tạo mã mới nhé.' }, 200, 0);
      }
      if (code !== 0) {
        return jsonResponse({ ok: false, status: 'error', error: d?.message || `Lỗi mã ${code}` }, 200, 0);
      }

      // Đăng nhập thành công! Gom cookie từ Set-Cookie (và theo go_url nếu cần)
      const collected = extractCookiesFromResponse(r);
      const goUrl = d?.data?.go_url || '';
      if (goUrl && !collected.some((p) => p.startsWith('SESSDATA='))) {
        try {
          const r2 = await fetch(goUrl, {
            headers: {
              ...PASSPORT_HEADERS,
              ...(collected.length ? { Cookie: collected.join('; ') } : {})
            },
            redirect: 'manual'
          });
          collected.push(...extractCookiesFromResponse(r2));
        } catch (_) {}
      }

      const cookie = normalizeBiliCookie(mergeCookiePairs(collected));
      if (!cookie) {
        return jsonResponse({
          ok: false,
          status: 'error',
          error: 'Đã xác nhận QR nhưng Bilibili không trả về phiên SESSDATA. Hãy thử đăng nhập bằng Cookie.'
        }, 200, 0);
      }

      const user = await fetchBiliUser(cookie);
      return jsonResponse({
        ok: true,
        status: 'confirmed',
        cookie,
        user: user || { isLogin: true, mid: '', nickname: 'Thành viên Bilibili', avatar: '', isVip: false, vipLabel: '' }
      }, 200, 0);
    }

    // 3. Kiểm tra phiên đăng nhập hiện tại qua header X-Bili-Cookie
    if (action === 'me') {
      const cookie = normalizeBiliCookie(context.request.headers.get('X-Bili-Cookie') || '');
      if (!cookie) return jsonResponse({ ok: true, loggedIn: false, user: null }, 200, 0);
      const user = await fetchBiliUser(cookie);
      if (!user || !user.isLogin) {
        return jsonResponse({ ok: true, loggedIn: false, user: null }, 200, 0);
      }
      return jsonResponse({ ok: true, loggedIn: true, user }, 200, 0);
    }

    return jsonResponse({ ok: false, error: 'Action không hợp lệ.' }, 400, 0);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, 0);
  }
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const rawCookie = body?.cookie || context.request.headers.get('X-Bili-Cookie') || '';
    const cookie = normalizeBiliCookie(rawCookie);
    if (!cookie) {
      return jsonResponse({ ok: false, error: 'Vui lòng dán giá trị SESSDATA hoặc chuỗi Cookie Bilibili.tv hợp lệ.' }, 400, 0);
    }
    const user = await fetchBiliUser(cookie);
    if (!user || !user.isLogin) {
      return jsonResponse({ ok: false, error: 'Cookie SESSDATA không hợp lệ hoặc đã hết hạn. Hãy lấy lại từ bilibili.tv.' }, 401, 0);
    }
    return jsonResponse({ ok: true, cookie, user }, 200, 0);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, 0);
  }
}
