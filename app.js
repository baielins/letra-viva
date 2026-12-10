/* Letra Viva: letras sincronizadas de lo que suena en Spotify + traducción al castellano.
   Sin servidor: Spotify (PKCE), LRCLIB (letras) y traductor gratuito. */
'use strict';

const $ = (id) => document.getElementById(id);
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem('lv_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('lv_' + k, JSON.stringify(v)); } catch {} },
  del: (k) => localStorage.removeItem('lv_' + k),
};
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
const API = 'https://api.spotify.com/v1';

/* ---------- utilidades ---------- */
let toastTimer;
function toast(msg, ms = 4500) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function show(id) { for (const s of ['setup', 'login', 'player']) $(s).hidden = s !== id; }

/* ---------- autenticación PKCE ---------- */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function randomStr(n = 64) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a).slice(0, n); }

async function login() {
  const verifier = randomStr(64);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomStr(16);
  localStorage.setItem('lv_verifier', verifier);
  localStorage.setItem('lv_state', state);
  const p = new URLSearchParams({ client_id: LS.get('cid'), response_type: 'code', redirect_uri: REDIRECT,
    code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state });
  location.href = 'https://accounts.spotify.com/authorize?' + p;
}

async function tokenRequest(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: LS.get('cid'), ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || 'Error ' + r.status);
  LS.set('tok', { access: j.access_token, refresh: j.refresh_token || LS.get('tok')?.refresh, exp: Date.now() + (j.expires_in - 60) * 1000 });
}

async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return;
  history.replaceState(null, '', REDIRECT);
  if (q.get('error')) { toast('Spotify canceló el inicio de sesión: ' + q.get('error')); return; }
  if (q.get('state') !== localStorage.getItem('lv_state')) { toast('Inicio de sesión no válido, prueba otra vez.'); return; }
  try {
    await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: localStorage.getItem('lv_verifier') });
  } catch (e) { toast('No se pudo conectar: ' + e.message + '. Revisa el Redirect URI y que tu email esté en User Management.', 9000); }
}

let refreshing = null;
async function accessToken() {
  const t = LS.get('tok');
  if (!t) return null;
  if (Date.now() < t.exp) return t.access;
  refreshing ||= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh }).finally(() => (refreshing = null));
  try { await refreshing; return LS.get('tok').access; } catch { LS.del('tok'); return null; }
}

async function api(path, opts = {}, retry = true) {
  const tok = await accessToken();
  if (!tok) { show('login'); throw new Error('sin sesión'); }
  const r = await fetch(API + path, { ...opts, headers: { Authorization: 'Bearer ' + tok, ...(opts.headers || {}) } });
  if (r.status === 401 && retry) { const t = LS.get('tok'); if (t) { t.exp = 0; LS.set('tok', t); } return api(path, opts, false); }
  if (r.status === 204 || r.status === 202) return null;
  const text = await r.text();
  let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) {
    const e = new Error(j?.error?.message || text.slice(0, 120) || 'Error ' + r.status);
    e.status = r.status; e.reason = j?.error?.reason; e.retryAfter = +r.headers.get('Retry-After') || 0; throw e;
  }
  return j;
}

/* ---------- reloj de la canción (suavizado, sin saltos) ---------- */
const S = { track: null, playing: false, progress: 0, stamp: 0, duration: 1, deviceId: null, volLock: 0, cmdUntil: 0,
  lyrics: null, plain: null, trans: null, cur: -1, view: 'now', lineEls: null, lastY: null };
const offset = () => LS.get('offset', 0);
const rawPos = () => S.progress + (S.playing ? performance.now() - S.stamp : 0);
const position = () => rawPos() + offset();
function setClock(p, playing) { S.progress = Math.max(0, p); S.stamp = performance.now(); S.playing = playing; }

let pollTimer, failCount = 0;
async function poll() {
  clearTimeout(pollTimer);
  let wait = document.hidden ? 8000 : 2000;
  try {
    const t0 = performance.now();
    const p = await api('/me/player');
    failCount = 0;
    applyPlayer(p, performance.now() - t0);
  } catch (e) {
    if (e.message === 'sin sesión') return;
    failCount++;
    if (e.status === 429) wait = Math.max(5000, e.retryAfter * 1000);
    else if (e.status === 403 && failCount === 1) reportErr('leer lo que suena', e);
    else if (failCount === 3) toast('Sin conexión con Spotify. Reintentando…');
    wait = Math.min(30000, wait * Math.min(failCount, 5));
  }
  pollTimer = setTimeout(poll, wait);
}

function applyPlayer(p, rtt) {
  const item = p && p.item;
  if (!item) { setIdle(true); return; }
  setIdle(false);
  const dev = p.device || {};
  S.deviceId = dev.id || S.deviceId;
  S.duration = item.duration_ms || 1;
  const serverPlaying = !!p.is_playing;
  const serverPos = (p.progress_ms || 0) + (serverPlaying ? Math.min(rtt, 1500) / 2 : 0);
  const newTrack = !S.track || S.track.id !== item.id;
  const recentCmd = Date.now() < S.cmdUntil;
  if (newTrack) setClock(serverPos, serverPlaying);
  else if (recentCmd) { /* acabamos de pulsar un botón: respetamos lo que muestra la app un momento */ }
  else if (serverPlaying !== S.playing) setClock(serverPos, serverPlaying);
  else {
    const drift = serverPos - rawPos();
    if (Math.abs(drift) > 1800) setClock(serverPos, serverPlaying);           // salto (has movido la barra en Spotify)
    else setClock(rawPos() + drift * 0.25, serverPlaying);                   // corrección suave
  }
  updatePlayBtn();
  if (Date.now() > S.volLock && dev.volume_percent != null) { $('vol').value = dev.volume_percent; $('volVal').textContent = dev.volume_percent; }
  $('vol').disabled = dev.supports_volume === false;
  if (newTrack) newSong(item);
}

function updatePlayBtn() {
  $('play').textContent = S.playing ? '⏸' : '▶';
  $('play').setAttribute('aria-label', S.playing ? 'Pausar' : 'Reproducir');
}

function setIdle(on) {
  $('idle').hidden = !on;
  $('controls').hidden = on || S.view === 'learn';
  if (on) { for (const v of ['now', 'follow', 'learn']) $(v).hidden = true; S.track = null; S.playing = false; }
  else setView(S.view);
}

function setView(v) {
  S.view = v;
  $('now').hidden = v !== 'now'; $('follow').hidden = v !== 'follow'; $('learn').hidden = v !== 'learn';
  document.body.classList.toggle('following', v === 'follow');
  document.body.classList.toggle('learning', v === 'learn');
  $('controls').hidden = !S.track || v === 'learn';
  if (v === 'follow') {
    S.cur = -1; layoutLyrics(true);
    try { navigator.wakeLock?.request('screen').then((l) => (S.wake = l)).catch(() => {}); } catch {}
  } else { S.wake?.release?.(); S.wake = null; }
  if (v === 'learn') openLearn();
}

function newSong(item) {
  const artists = (item.artists || (item.show ? [item.show] : [])).map((a) => a.name).join(', ');
  const img = (item.album?.images || item.images || [])[0]?.url || '';
  S.track = { id: item.id, name: item.name, artist: artists, mainArtist: item.artists?.[0]?.name || artists, album: item.album?.name || '', img, dur: item.duration_ms };
  S.lyrics = null; S.plain = null; S.trans = null; S.cur = -1; S.lesson = null;
  $('title').textContent = $('ftitle').textContent = $('ltitle').textContent = item.name;
  $('artist').textContent = $('fartist').textContent = artists;
  $('cover').src = $('fcover').src = img;
  $('tDur').textContent = fmt(item.duration_ms);
  tint(img);
  renderLyricsMsg('Buscando la letra…');
  $('tNow').textContent = ''; $('tNext').textContent = '';
  if (S.view === 'learn') setView('now');
  loadLyrics(S.track);
}

/* color de fondo según la portada */
function tint(url) {
  if (!url) return;
  const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0, 16, 16);
      const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4, k = 0.5;
      document.documentElement.style.setProperty('--a1', `rgb(${(r / n) * k | 0},${(g / n) * k | 0},${(b / n) * k | 0})`);
    } catch {}
  };
  im.src = url;
}

/* ---------- controles ---------- */
function reportErr(what, e) {
  let msg;
  if (e.status === 403 && e.reason === 'PREMIUM_REQUIRED') msg = `Spotify dice que para ${what} hace falta Premium en la cuenta conectada.`;
  else if (e.status === 403) msg = `Spotify no deja ${what} desde esta app (${e.message}). Puede ser una limitación de las apps en modo desarrollo.`;
  else if (e.status === 404) msg = 'No hay ningún Spotify activo. Abre Spotify y dale a play una vez.';
  else if (e.status === 429) msg = 'Spotify pide ir más despacio. Espera unos segundos.';
  else msg = `No se pudo ${what}: ${e.message}`;
  toast(msg, 8000);
  LS.set('lastErr', `${new Date().toLocaleTimeString()} · ${what}: ${e.status || ''} ${e.reason || ''} ${e.message}`);
  $('openSp').hidden = false;
}

const dev = () => (S.deviceId ? 'device_id=' + encodeURIComponent(S.deviceId) : '');
async function control(what, run, optimistic, revert) {
  optimistic?.();
  S.cmdUntil = Date.now() + 2500;
  try { await run(); $('openSp').hidden = true; setTimeout(poll, 700); }
  catch (e) {
    revert?.(); S.cmdUntil = 0; reportErr(what, e);
    if (e.status === 404 && S.deviceId) {   // reintento sin forzar el dispositivo
      try { await run(true); toast('Hecho'); } catch {}
    }
    setTimeout(poll, 400);
  }
}

function bindControls() {
  $('play').onclick = () => {
    const was = S.playing, pos = rawPos();
    control(was ? 'pausar' : 'reproducir',
      (noDev) => api(`/me/player/${was ? 'pause' : 'play'}${!noDev && dev() ? '?' + dev() : ''}`, { method: 'PUT' }),
      () => { setClock(pos, !was); updatePlayBtn(); if (navigator.vibrate) navigator.vibrate(10); },
      () => { setClock(pos, was); updatePlayBtn(); });
  };
  $('next').onclick = () => control('pasar a la siguiente', (noDev) => api('/me/player/next' + (!noDev && dev() ? '?' + dev() : ''), { method: 'POST' }));
  $('prev').onclick = () => control('volver a la anterior', (noDev) => api('/me/player/previous' + (!noDev && dev() ? '?' + dev() : ''), { method: 'POST' }));
  let volT, volWarned = false;
  $('vol').oninput = () => {
    $('volVal').textContent = $('vol').value; S.volLock = Date.now() + 4000;
    clearTimeout(volT);
    volT = setTimeout(async () => {
      try { await api('/me/player/volume?volume_percent=' + $('vol').value + (dev() ? '&' + dev() : ''), { method: 'PUT' }); }
      catch (e) { if (!volWarned) { volWarned = true; toast(e.status === 403 ? 'Spotify no deja cambiar el volumen de este aparato desde fuera (pasa con el iPhone). Usa los botones laterales.' : 'No se pudo cambiar el volumen: ' + e.message, 8000); } }
    }, 250);
  };
  $('followBtn').onclick = () => setView('follow');
  $('closeFollow').onclick = () => setView('now');
  $('learnBtn').onclick = $('learnBtn2').onclick = () => setView('learn');
  $('closeLearn').onclick = () => setView('now');
  document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t)); renderLearnTab(t.dataset.tab); }));
}

/* ---------- letras (LRCLIB) ---------- */
const clean = (s) => s.replace(/\s*[-–]\s*(remaster(ed)?|live|radio edit|mono|stereo|\d{4} remaster).*$/i, '').replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/i, '').trim();

async function lrclib(path) {
  const r = await fetch('https://lrclib.net/api/' + path);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
}

async function fetchLyrics(t) {
  const key = 'ly_' + t.id; const cached = LS.get(key);
  if (cached) return cached;
  const dur = Math.round(t.dur / 1000);
  const tries = [
    () => lrclib('get?' + new URLSearchParams({ artist_name: t.mainArtist, track_name: t.name, album_name: t.album, duration: dur })),
    () => lrclib('get?' + new URLSearchParams({ artist_name: t.mainArtist, track_name: clean(t.name), duration: dur })),
    async () => {
      const list = await lrclib('search?' + new URLSearchParams({ track_name: clean(t.name), artist_name: t.mainArtist })) || [];
      const ok = list.filter((x) => Math.abs((x.duration || 0) - dur) <= 4);
      return ok.find((x) => x.syncedLyrics) || ok.find((x) => x.instrumental) || ok.find((x) => x.plainLyrics) || null;
    },
  ];
  let res = null;
  for (const f of tries) { try { res = await f(); } catch {} if (res && (res.syncedLyrics || res.instrumental)) break; }
  const out = res ? { synced: res.syncedLyrics || null, plain: res.plainLyrics || null, instrumental: !!res.instrumental } : null;
  if (out) LS.set(key, out);
  return out;
}

function parseLRC(txt) {
  const lines = [];
  for (const raw of txt.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) lines.push({ t: (+m[1] * 60 + parseFloat(m[2].replace(':', '.'))) * 1000, text });
  }
  lines.sort((a, b) => a.t - b.t);
  // quitar líneas vacías seguidas (dejan huecos raros)
  const out = lines.filter((l, i) => l.text || !lines[i - 1] || lines[i - 1].text);
  out.forEach((l, i) => {
    const next = out[i + 1]?.t ?? l.t + 6000;
    const words = l.text ? l.text.split(/\s+/) : [];
    const span = Math.min(next - l.t, Math.max(1200, words.join('').length * 80 + words.length * 150));
    const weights = words.map((w) => w.length + 2), total = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    l.words = words.map((w, k) => { const s = l.t + (acc / total) * span; acc += weights[k]; return { w, s, e: l.t + (acc / total) * span }; });
  });
  return out;
}

async function loadLyrics(t) {
  let data = null;
  try { data = await fetchLyrics(t); } catch {}
  if (!S.track || S.track.id !== t.id) return;
  if (!data) { renderLyricsMsg('No he encontrado la letra de esta canción.'); return; }
  if (data.instrumental) { renderLyricsMsg('♪ Canción instrumental ♪'); return; }
  if (!data.synced) {
    S.lyrics = null; S.plain = data.plain.split('\n');
    $('lyrics').innerHTML = '<div class="inner plain">' + S.plain.map((l) => `<p class="line">${esc(l) || '&nbsp;'}</p>`).join('') + '</div><p class="small" style="text-align:center">Letra sin sincronizar</p>';
    $('lyrics').classList.add('scroll');
    return;
  }
  S.lyrics = parseLRC(data.synced);
  renderLyrics();
  translateLyrics(t);
}

function renderLyricsMsg(msg) { S.lyrics = null; S.lineEls = null; $('lyrics').classList.remove('scroll'); $('lyrics').innerHTML = `<p class="msg">${esc(msg)}</p>`; }

function renderLyrics() {
  $('lyrics').classList.remove('scroll');
  const html = S.lyrics.map((l, i) => `<p class="line" data-i="${i}">${l.words.length ? l.words.map((w) => `<span class="w">${esc(w.w)}</span>`).join(' ') : '<span class="dots">♪ ♪ ♪</span>'}</p>`).join('');
  $('lyrics').innerHTML = `<div class="inner">${html}</div>`;
  S.lineEls = [...$('lyrics').querySelectorAll('.line')];
  S.cur = -1; S.lastY = null;
  layoutLyrics(true);
}

// coloca la línea actual a ~38 % de la altura; solo se mueve cuando cambia de línea
function layoutLyrics(instant) {
  if (!S.lyrics || !S.lineEls || $('follow').hidden) return;
  const el = S.lineEls[Math.max(0, S.cur)]; if (!el) return;
  const box = $('lyrics').clientHeight; if (!box) return;
  const inner = $('lyrics').firstElementChild;
  const y = Math.round(box * 0.38 - el.offsetTop - el.offsetHeight / 2);
  if (y === S.lastY) return;
  S.lastY = y;
  if (instant) inner.style.transition = 'none';
  inner.style.transform = `translateY(${y}px)`;
  if (instant) { void inner.offsetHeight; inner.style.transition = ''; }
}

/* ---------- traducción ---------- */
async function gtx(text) {
  const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=es&dt=t&q=' + encodeURIComponent(text));
  if (!r.ok) throw new Error('gtx ' + r.status);
  const j = await r.json();
  return { text: (j[0] || []).map((s) => s[0] || '').join(''), lang: j[2] };
}
async function mymemory(text) {
  const r = await fetch('https://api.mymemory.translated.net/get?' + new URLSearchParams({ q: text.slice(0, 480), langpair: 'en|es' }));
  const j = await r.json();
  return j.responseData?.translatedText || '';
}

async function translateLines(lines) {
  const out = new Array(lines.length).fill('');
  let chunk = [], size = 0, lang = null;
  const flush = async () => {
    if (!chunk.length) return;
    const idx = chunk.map((c) => c.i), txt = chunk.map((c) => c.s).join('\n');
    chunk = []; size = 0;
    try {
      const res = await gtx(txt); lang ||= res.lang;
      const parts = res.text.split('\n');
      if (parts.length === idx.length) { idx.forEach((k, n) => (out[k] = parts[n].trim())); return; }
      for (const k of idx) out[k] = (await gtx(lines[k])).text.trim();
    } catch {
      for (const k of idx) { try { out[k] = await mymemory(lines[k]); } catch {} }
    }
  };
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    if (size + lines[i].length > 1400) await flush();
    chunk.push({ i, s: lines[i] }); size += lines[i].length + 1;
  }
  await flush();
  return { out, lang };
}

async function translateLyrics(t) {
  if (!LS.get('trOn', true) || !S.lyrics) { $('tNow').textContent = ''; return; }
  const key = 'tr_' + t.id;
  let tr = LS.get(key);
  if (!tr) {
    $('tNow').textContent = 'Traduciendo…';
    const res = await translateLines(S.lyrics.map((l) => l.text));
    tr = { lines: res.out, lang: res.lang };
    if (res.out.some(Boolean)) LS.set(key, tr);
  }
  if (!S.track || S.track.id !== t.id) return;
  S.trans = tr;
  S.transShown = -2;
  if (tr.lang === 'es') $('tNow').textContent = 'La canción ya está en castellano.';
}

/* ---------- aprender ---------- */
async function openLearn() {
  const body = $('lbody');
  if (!S.track) return;
  const lines = S.lyrics ? S.lyrics.map((l) => l.text) : S.plain;
  if (!lines) { body.innerHTML = '<p class="msg">Todavía no tengo la letra de esta canción.</p>'; return; }
  if (S.trans?.lang === 'es') { body.innerHTML = '<p class="msg">Esta canción ya está en castellano 🙂 Pon una en inglés para aprender.</p>'; return; }
  if (S.lesson && S.lesson.id === S.track.id) { renderLearnTab(currentTab()); return; }
  body.innerHTML = '<div class="spin"></div><p class="msg" id="lprog" style="padding-top:0">Preparando la lección…</p>';
  const id = S.track.id;
  let trLines = S.trans?.lines;
  if (!trLines && S.lyrics) { try { trLines = (await translateLines(lines)).out; } catch {} }
  const lesson = await Learn.build(S.track, lines, trLines, (d, n) => { const p = $('lprog'); if (p) p.textContent = `Preparando la lección… ${d}/${n} palabras`; });
  if (!S.track || S.track.id !== id) return;
  S.lesson = { id, ...lesson };
  renderLearnTab(currentTab());
}
const currentTab = () => document.querySelector('.tab.on')?.dataset.tab || 'vocab';
function renderLearnTab(tab) {
  if (!S.lesson) return;
  const el = $('lbody'); el.scrollTop = 0;
  if (tab === 'expr') Learn.renderExpr(el, S.lesson);
  else if (tab === 'quiz') Learn.renderQuiz(el, S.lesson);
  else Learn.renderVocab(el, S.lesson);
}

/* ---------- bucle de animación ---------- */
function currentLine(pos) {
  const L = S.lyrics;
  let lo = 0, hi = L.length - 1, i = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (L[m].t <= pos) { i = m; lo = m + 1; } else hi = m - 1; }
  // histéresis: no volver a la línea anterior por un pequeño desajuste del reloj
  if (S.cur >= 0 && i < S.cur && pos > L[S.cur].t - 900) i = S.cur;
  return i;
}

function frame() {
  requestAnimationFrame(frame);
  if (!S.track) return;
  const pos = position(), real = rawPos();
  const pct = Math.min(100, (real / S.duration) * 100) + '%';
  $('prog').style.width = $('fprog').style.width = pct;
  $('tCur').textContent = fmt(real);
  if (!S.lyrics || !S.lineEls || S.view !== 'follow') return;
  const i = currentLine(pos);
  if (i !== S.cur) {
    const prev = S.cur; S.cur = i;
    if (prev >= 0 && S.lineEls[prev]) { S.lineEls[prev].classList.remove('cur'); S.lineEls[prev].classList.add('past'); }
    if (i >= 0) { S.lineEls[i].classList.add('cur'); S.lineEls[i].classList.remove('past'); }
    if (prev === -1 || Math.abs(i - prev) > 1) S.lineEls.forEach((el, k) => { el.classList.toggle('past', k < i); el.classList.toggle('cur', k === i); });
    layoutLyrics(prev === -1 || Math.abs(i - prev) > 3);
  }
  if (i >= 0) {
    const l = S.lyrics[i], spans = S.lineEls[i].children;
    for (let k = 0; k < l.words.length; k++) {
      const w = l.words[k];
      const p = pos <= w.s ? 0 : pos >= w.e ? 100 : ((pos - w.s) / (w.e - w.s)) * 100;
      spans[k].style.setProperty('--p', p.toFixed(1) + '%');
    }
  }
  if (S.trans && S.trans.lang !== 'es' && S.transShown !== i) {
    S.transShown = i;
    const find = (from) => { for (let k = from; k < S.lyrics.length; k++) if (S.trans.lines[k]) return S.trans.lines[k]; return ''; };
    $('tNow').textContent = i >= 0 ? (S.trans.lines[i] || (S.lyrics[i].text ? '' : '♪')) : '';
    $('tNext').textContent = find(i + 1);
  }
}

/* ---------- menú ---------- */
function bindMenu() {
  const root = document.documentElement.style;
  const fs = LS.get('fs2', 42), ts = LS.get('ts', 27);
  root.setProperty('--fs', fs + 'px'); root.setProperty('--tfs', ts + 'px');
  $('fsize').value = fs; $('tsize').value = ts;
  const showOff = () => ($('offVal').textContent = (offset() / 1000).toFixed(2).replace('.', ',') + ' s');
  showOff();
  $('menuBtn').onclick = () => { $('lastErr').textContent = LS.get('lastErr') ? 'Último aviso de Spotify: ' + LS.get('lastErr') : ''; $('menu').showModal(); };
  $('closeMenu').onclick = () => $('menu').close();
  $('offMinus').onclick = () => { LS.set('offset', offset() - 250); showOff(); };
  $('offPlus').onclick = () => { LS.set('offset', offset() + 250); showOff(); };
  $('trOn').checked = LS.get('trOn', true);
  $('trOn').onchange = () => { LS.set('trOn', $('trOn').checked); S.trans = null; $('tNow').textContent = ''; $('tNext').textContent = ''; if (S.track) translateLyrics(S.track); };
  $('fsize').oninput = () => { LS.set('fs2', +$('fsize').value); root.setProperty('--fs', $('fsize').value + 'px'); S.lastY = null; layoutLyrics(true); };
  $('tsize').oninput = () => { LS.set('ts', +$('tsize').value); root.setProperty('--tfs', $('tsize').value + 'px'); };
  $('logout').onclick = () => { LS.del('tok'); $('menu').close(); clearTimeout(pollTimer); show('login'); };
  // tocar el título en modo seguir también abre el menú
  $('ftitle').onclick = $('menuBtn').onclick;
}

/* ---------- arranque ---------- */
async function main() {
  $('redir').textContent = REDIRECT;
  $('copyRedir').onclick = () => navigator.clipboard?.writeText(REDIRECT).then(() => toast('Copiado'));
  $('saveCid').onclick = () => {
    const v = $('cid').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(v)) { toast('El Client ID tiene 32 letras y números. Revisa que esté completo.'); return; }
    LS.set('cid', v); login();
  };
  $('loginBtn').onclick = login;
  $('resetCid').onclick = () => { LS.del('cid'); LS.del('tok'); show('setup'); };
  bindControls(); bindMenu();
  // recolocar solo si cambia de verdad el tamaño de la zona de la letra
  let lastH = 0;
  new ResizeObserver(() => { const h = $('lyrics').clientHeight; if (Math.abs(h - lastH) > 4) { lastH = h; S.lastY = null; layoutLyrics(true); } }).observe($('lyrics'));
  document.fonts?.ready?.then(() => { S.lastY = null; layoutLyrics(true); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && LS.get('tok')) poll(); });

  if (!LS.get('cid')) { show('setup'); return; }
  await handleRedirect();
  if (!LS.get('tok')) { show('login'); return; }
  show('player'); setIdle(true);
  requestAnimationFrame(frame);
  poll();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
main();
