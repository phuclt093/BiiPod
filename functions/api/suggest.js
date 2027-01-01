export async function onRequestGet({ request }) {
  const q = new URL(request.url).searchParams.get('q')?.trim();
  if (!q || q.length < 2 || q.length > 96 || /https?:/i.test(q)) return Response.json([]);
  const url = new URL('https://suggestqueries.google.com/complete/search');
  url.search = new URLSearchParams({client:'firefox', ds:'yt', hl:'vi', gl:'VN', oe:'utf-8', q});
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 2500);
  try {
    const res = await fetch(url, { signal: timeout.signal });
    const terms = res.ok && (await res.json())?.[1];
    return Response.json(Array.isArray(terms) ? terms.filter(x => typeof x === 'string').slice(0, 8) : [],
      {headers: {'Cache-Control': 'private, max-age=120'}});
  } catch {
    return Response.json([]);
  } finally {
    clearTimeout(timer);
  }
}
