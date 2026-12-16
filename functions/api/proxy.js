/* Cloudflare Edge Streaming Proxy — chỉ cho phép CDN video YouTube (*.googlevideo.com) & Bilibili.tv (Akamai/Bilivideo) */

const YT_HOST_RE = /^[a-z0-9.-]+\.googlevideo\.com$/i;
const BILI_HOST_RE = /^[a-z0-9.-]+\.(akamaized\.net|bilivideo\.com|bilivideo\.cn|bstarstatic\.com)$/i;

export async function onRequestGet(context) {
  try {
    const reqUrl = new URL(context.request.url);
    const targetRaw = reqUrl.searchParams.get('u') || '';
    const src = (reqUrl.searchParams.get('src') || '').toLowerCase();
    if (!targetRaw) return new Response('Missing url', { status: 400 });

    const target = new URL(targetRaw);
    const isYt = YT_HOST_RE.test(target.hostname);
    const isBili = BILI_HOST_RE.test(target.hostname);
    if (target.protocol !== 'https:' || (!isYt && !isBili)) {
      return new Response('Forbidden host', { status: 403 });
    }

    const headers = new Headers();
    if (isBili || src === 'bili') {
      headers.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
      headers.set('Referer', 'https://www.bilibili.tv/vi/');
      headers.set('Origin', 'https://www.bilibili.tv');
    } else {
      headers.set('User-Agent', 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)');
    }
    const range = context.request.headers.get('Range');
    if (range) headers.set('Range', range);

    const upstream = await fetch(target.toString(), { headers });
    const outHeaders = new Headers();
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const val = upstream.headers.get(h);
      if (val) outHeaders.set(h, val);
    }
    outHeaders.set('Access-Control-Allow-Origin', '*');
    outHeaders.set('Cache-Control', 'no-store');

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders
    });
  } catch (err) {
    return new Response(`Proxy error: ${err?.message || err}`, { status: 502 });
  }
}
