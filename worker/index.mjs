// Cloudflare Worker version of server.js
// - /api/info and /api/download are handled here
// - everything else (pages, css, js, sitemap...) is served from /public as static assets

const HOSTS = ['https://www.tikwm.com/api/', 'https://tikwm.com/api/'];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
function post(i, url) {
  return fetch(HOSTS[i % 2], {
    method: 'POST',
    body: new URLSearchParams({ url, hd: '1' }),
    signal: AbortSignal.timeout(15000),
    headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', origin: 'https://www.tikwm.com', referer: 'https://www.tikwm.com/' }
  });
}

const ALLOWED = /(^|\.)(tikwm\.com|tiktokcdn\.com|tiktokcdn-us\.com|muscdn\.com)$/;
const abs = p => (!p ? null : p.startsWith('http') ? p : 'https://www.tikwm.com' + p);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });

function isTikTok(v) {
  try {
    const u = new URL(v);
    return ['http:', 'https:'].includes(u.protocol) && /(^|\.)tiktok\.com$/.test(u.hostname);
  } catch { return false; }
}

// Only fetch from known media hosts (so this cannot be used as an open proxy)
async function safeFetch(url, hops = 0) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED.test(u.hostname)) throw new Error('blocked host');
  const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
  const loc = r.headers.get('location');
  if (r.status >= 300 && r.status < 400 && loc && hops < 3) return safeFetch(new URL(loc, u).href, hops + 1);
  return r;
}

// Look the post up: retry when the provider says "slow down", never swallow the real reason
async function lookup(url) {
  let why = 'unknown';
  for (let i = 0; i < 4; i++) {
    try {
      const r = await post(i, url);
      const text = await r.text();
      let j;
      try { j = JSON.parse(text); } catch { why = 'http' + r.status; console.error('lookup: not JSON, status', r.status, text.slice(0, 120)); await sleep(1100); continue; }
      if (j.data) return j.data;
      why = String(j.msg || 'provider').slice(0, 40);
      console.error('lookup: provider said', j.code, j.msg);
      if (/limit|busy|try again|frequen/i.test(String(j.msg || ''))) { await sleep(1300); continue; }
      return null; // post really not available
    } catch (e) { why = 'net:' + (e.name || 'err'); console.error('lookup: request failed:', e.message); await sleep(500); }
  }
  const err = new Error('upstream unavailable'); err.why = why; throw err;
}

async function info(url) {
  const link = String(url.searchParams.get('url') || '').trim();
  if (!isTikTok(link)) return json({ code: 'invalid', error: 'Paste a valid TikTok link.' }, 400);

  // 10-minute cache per link (Cloudflare Cache API, works on a custom domain)
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request('https://cache.saatik.internal/info?u=' + encodeURIComponent(link));
  try { const hit = cache && await cache.match(key); if (hit) return new Response(hit.body, { status: 200, headers: hit.headers }); } catch {}

  try {
    const d = await lookup(link);
    const images = d && Array.isArray(d.images) ? d.images.map(abs).filter(Boolean) : [];
    if (!d || (!d.play && !images.length)) return json({ code: 'notfound', error: 'Post not found. It may be private or removed.' }, 404);
    const body = {
      title: d.title || 'TikTok video',
      author: (d.author && (d.author.nickname || d.author.unique_id)) || '',
      cover: abs(d.cover),
      duration: d.duration || 0,
      images,
      video: images.length ? null : abs(d.play),
      hd: images.length ? null : abs(d.hdplay),
      music: abs(d.music)
    };
    const res = json(body);
    try {
      if (cache) {
        const copy = new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' } });
        await cache.put(key, copy);
      }
    } catch {}
    return res;
  } catch (e) {
    return json({ code: 'busy', why: (e && e.why) || 'error', error: 'The service is busy. Try again in a moment.' }, 502);
  }
}

async function download(url) {
  try {
    const r = await safeFetch(String(url.searchParams.get('u') || ''));
    if (!r.ok || !r.body) return new Response('Download failed. Go back and try again.', { status: 502 });
    let ext = ['mp3', 'jpg'].includes(url.searchParams.get('e')) ? url.searchParams.get('e') : 'mp4';
    const name = String(url.searchParams.get('n') || 'tiktok').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'tiktok';
    let type = ext === 'mp3' ? 'audio/mpeg' : ext === 'jpg' ? (r.headers.get('content-type') || 'image/jpeg') : 'video/mp4';
    if (ext === 'jpg') {
      if (/webp/.test(type)) ext = 'webp';
      else if (/png/.test(type)) ext = 'png';
      else if (!/^image\//.test(type)) type = 'image/jpeg';
    }
    const headers = new Headers({
      'content-type': type,
      'content-disposition': `attachment; filename="${name}.${ext}"`,
      'cache-control': 'no-store'
    });
    const len = r.headers.get('content-length');
    if (len) headers.set('content-length', len);
    return new Response(r.body, { status: 200, headers });
  } catch {
    return new Response('Bad link.', { status: 400 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/info') return info(url);
    if (url.pathname === '/api/download') return download(url);
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request); // static pages
  }
};
