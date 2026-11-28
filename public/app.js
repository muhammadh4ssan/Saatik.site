(() => {
  const $ = s => document.querySelector(s);
  const T = window.T;
  const url = $('#url'), go = $('#go'), msg = $('#msg'), res = $('#res');
  const root = document.documentElement, tb = $('#theme');

  // theme toggle
  function paint() {
    const light = root.dataset.theme === 'light';
    tb.textContent = light ? '\u263E' : '\u2600\uFE0E';
    tb.setAttribute('aria-label', light ? T.toDark : T.toLight);
  }
  tb.onclick = () => {
    const n = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = n;
    try { localStorage.setItem('theme', n); } catch {}
    paint();
  };
  paint();

  // looks picker
  const lb = $('#looks'), sheet = $('#sheet');
  const setSheet = o => { sheet.hidden = !o; lb.setAttribute('aria-expanded', String(o)); };
  lb.onclick = e => { e.stopPropagation(); setSheet(sheet.hidden); };
  document.addEventListener('click', () => setSheet(false));
  const paintL = () => sheet.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.look === root.dataset.look)));
  sheet.querySelectorAll('button').forEach(x => x.onclick = () => {
    root.dataset.look = x.dataset.look;
    try { localStorage.setItem('look', x.dataset.look); } catch {}
    paintL(); setSheet(false);
  });
  if (!root.dataset.look) root.dataset.look = 'liquid';
  paintL();

  // recent history
  const hist = $('#hist'), hl = $('#hl'); $('#hh').textContent = T.recent || 'Recent';
  const getH = () => { try { return JSON.parse(localStorage.getItem('hist') || '[]'); } catch { return []; } };
  function drawH() {
    const h = getH(); hist.hidden = !h.length; hl.textContent = '';
    h.forEach(x => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hrow';
      const im = document.createElement('img'); im.alt = ''; im.referrerPolicy = 'no-referrer'; if (x.c) im.src = x.c;
      const sp = document.createElement('span'); sp.textContent = x.t || x.u;
      b.append(im, sp); b.onclick = () => { url.value = x.u; run(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      hl.appendChild(b);
    });
  }
  function addH(x) {
    try { const h = [x, ...getH().filter(y => y.u !== x.u)].slice(0, 5); localStorage.setItem('hist', JSON.stringify(h)); } catch {}
    drawH();
  }
  drawH();

  // labels
  $('#b-hd').textContent = T.hd; $('#b-sd').textContent = T.sd;
  $('#b-mp3').textContent = T.mp3; $('#b-all').textContent = T.all;

  $('#paste').onclick = async () => {
    try { url.value = (await navigator.clipboard.readText()).trim(); run(); return; }
    catch { msg.textContent = T.clip; }
  };
  url.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
  go.onclick = run;
  let lastName = 'tiktok';
  const loadZip = () => new Promise((ok, no) => {
    if (window.JSZip) return ok();
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
    s.onload = ok; s.onerror = no; document.head.appendChild(s);
  });
  $('#b-all').onclick = async () => {
    const links = [...document.querySelectorAll('#grid a')];
    if (!links.length) return;
    const btn = $('#b-all'); btn.disabled = true;
    try {
      await loadZip();
      const zip = new JSZip();
      for (let i = 0; i < links.length; i++) {
        msg.textContent = T.zipping + ' ' + (i + 1) + '/' + links.length;
        const r = await fetch(links[i].href);
        if (!r.ok) throw new Error('fetch');
        const b = await r.blob();
        const ext = /webp/.test(b.type) ? 'webp' : /png/.test(b.type) ? 'png' : 'jpg';
        zip.file('photo-' + (i + 1) + '.' + ext, b);
      }
      const out = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out); a.download = lastName + '-photos.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      msg.textContent = '';
    } catch { msg.textContent = T.err.busy; }
    btn.disabled = false;
  };

  // sticky bottom ad: reserve space, allow closing
  const sticky = $('#ad-sticky');
  if (sticky) {
    document.body.classList.add('has-sticky');
    $('#ad-x').onclick = () => { sticky.remove(); document.body.classList.remove('has-sticky'); };
  }

  const dl = (u, n, e) => '/api/download?u=' + encodeURIComponent(u) + '&n=' + encodeURIComponent(n) + '&e=' + e;

  async function run() {
    const v = url.value.trim();
    if (!v) { msg.textContent = T.first; return; }
    msg.textContent = T.getting;
    res.hidden = true; $('#photos').hidden = true; go.disabled = true;
    try {
      const r = await fetch('/api/info?url=' + encodeURIComponent(v));
      const d = await r.json();
      if (!r.ok) { const e = new Error((T.err[d.code] || T.err.generic) + (d.why ? ' [' + d.why + ']' : '')); e.known = true; throw e; }
      const imgs = d.images || [];
      const name = (d.author || 'tiktok') + '-' + Date.now().toString().slice(-5);
      lastName = name;
      $('#cover').src = d.cover || imgs[0] || '';
      $('#title').textContent = d.title;
      $('#author').textContent = (d.author ? '@' + d.author : '') + (d.duration ? ' \u00B7 ' + d.duration + 's' : '');
      $('#b-hd').hidden = !d.hd; if (d.hd) $('#b-hd').href = dl(d.hd, name + '-hd', 'mp4');
      $('#b-sd').hidden = !d.video; if (d.video) $('#b-sd').href = dl(d.video, name, 'mp4');
      $('#b-mp3').hidden = !d.music; if (d.music) $('#b-mp3').href = dl(d.music, name, 'mp3');
      const grid = $('#grid'); grid.innerHTML = '';
      imgs.forEach((u, i) => {
        const a = document.createElement('a');
        a.href = dl(u, name + '-' + (i + 1), 'jpg'); a.setAttribute('download', '');
        const im = document.createElement('img');
        im.src = u; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.alt = T.photo + ' ' + (i + 1);
        const sp = document.createElement('span'); sp.textContent = T.save;
        a.append(im, sp); grid.appendChild(a);
      });
      $('#ph-count').textContent = imgs.length + ' ' + (imgs.length === 1 ? T.photo : T.photos);
      $('#photos').hidden = !imgs.length;
      res.hidden = false; msg.textContent = ''; addH({ u: v, t: d.title, c: d.cover || imgs[0] || '' });
      res.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { msg.textContent = e.known ? e.message : T.err.busy; }
    go.disabled = false;
  }
})();
