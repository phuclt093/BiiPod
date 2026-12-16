/* Cloudflare Edge Streaming Proxy chỉ cho phép host *.googlevideo.com (vượt chặn embed + hỗ trợ tua HTTP 206) */

const ALLOWED_HOST_RE = /^[a-z0-9.-]+\.googlevideo\.com$/i;

export async function onRequestGet(context) {
  try {
    const reqUrl = new URL(context.request.url);
    const targetRaw = reqUrl.searchParams.get('u') || '';
    if (!targetRaw) return new Response('Missing url', { status: 400 });

    const target = new URL(targetRaw);
    if (target.protocol !== 'https:' || !ALLOWED_HOST_RE.test(target.hostname)) {
      return new Response('Forbidden host', { status: 403 });
    }

    const headers = new Headers();
    headers.set('User-Agent', 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)');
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
