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
function toast(msg, ms = 4200) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function show(id) { for (const s of ['setup', 'login', 'player']) $(s).hidden = s !== id; }

/* ---------- autenticación PKCE ---------- */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function randomStr(n = 64) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a).slice(0, n); }

async function login() {
  const verifier = randomStr(64);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomStr(16);
  sessionStorage.setItem('lv_verifier', verifier);
  sessionStorage.setItem('lv_state', state);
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
  if (q.get('state') !== sessionStorage.getItem('lv_state')) { toast('Inicio de sesión no válido, prueba otra vez.'); return; }
  try {
    await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: sessionStorage.getItem('lv_verifier') });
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
  if (!r.ok) { const e = new Error(j?.error?.message || 'Error ' + r.status); e.status = r.status; e.reason = j?.error?.reason; e.retryAfter = +r.headers.get('Retry-After') || 0; throw e; }
  return j;
}

/* ---------- estado del reproductor ---------- */
const S = { track: null, playing: false, progress: 0, stamp: 0, duration: 1, volume: null, volLock: 0, lyrics: null, trans: null, cur: -1, follow: false };
const offset = () => LS.get('offset', 0);
const position = () => S.progress + (S.playing ? performance.now() - S.stamp : 0) + offset();

let pollTimer, failCount = 0;
async function poll() {
  clearTimeout(pollTimer);
  let wait = document.hidden ? 8000 : 2000;
  try {
    const p = await api('/me/player');
    failCount = 0;
    applyPlayer(p);
  } catch (e) {
    if (e.message === 'sin sesión') return;
    failCount++;
    if (e.status === 429) wait = Math.max(5000, e.retryAfter * 1000);
    else if (e.status === 403 && failCount === 1) toast('Spotify ha bloqueado la lectura: ' + e.message + '. Comprueba que tu email está en User Management de tu app.', 9000);
    else if (failCount === 3) toast('Sin conexión con Spotify. Reintentando…');
    wait = Math.min(30000, wait * Math.min(failCount, 5));
  }
  pollTimer = setTimeout(poll, wait);
}

function applyPlayer(p) {
  const item = p && p.item;
  if (!item) { setIdle(true); return; }
  setIdle(false);
  S.playing = !!p.is_playing;
  S.progress = p.progress_ms || 0;
  S.stamp = performance.now();
  S.duration = item.duration_ms || 1;
  $('play').textContent = S.playing ? '⏸' : '▶';
  $('play').setAttribute('aria-label', S.playing ? 'Pausar' : 'Reproducir');
  const dev = p.device || {};
  if (Date.now() > S.volLock && dev.volume_percent != null) { $('vol').value = dev.volume_percent; $('volVal').textContent = dev.volume_percent; }
  $('vol').disabled = dev.supports_volume === false;
  if (!S.track || S.track.id !== item.id) newTrack(item);
}

function setIdle(on) {
  $('idle').hidden = !on;
  $('controls').hidden = on;
  if (on) { $('now').hidden = true; $('follow').hidden = true; S.track = null; S.playing = false; }
  else { $('now').hidden = S.follow; $('follow').hidden = !S.follow; }
}

function newTrack(item) {
  const artists = (item.artists || item.show && [item.show] || []).map((a) => a.name).join(', ');
  const img = (item.album?.images || item.images || [])[0]?.url || '';
  S.track = { id: item.id, name: item.name, artist: artists, mainArtist: item.artists?.[0]?.name || artists, album: item.album?.name || '', img, dur: item.duration_ms };
  S.lyrics = null; S.trans = null; S.cur = -1;
  $('title').textContent = $('ftitle').textContent = item.name;
  $('artist').textContent = $('fartist').textContent = artists;
  $('cover').src = $('fcover').src = img;
  $('tDur').textContent = fmt(item.duration_ms);
  tint(img);
  renderLyricsMsg('Buscando la letra…');
  $('tNow').textContent = ''; $('tNext').textContent = '';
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
      const n = d.length / 4, k = 0.55;
      document.documentElement.style.setProperty('--a1', `rgb(${(r / n) * k | 0},${(g / n) * k | 0},${(b / n) * k | 0})`);
    } catch {}
  };
  im.src = url;
}

/* ---------- controles ---------- */
async function control(fn, optimistic) {
  optimistic?.();
  try { await fn(); setTimeout(poll, 350); }
  catch (e) {
    if (e.status === 403) toast(e.reason === 'PREMIUM_REQUIRED' ? 'Los controles necesitan Spotify Premium.' : 'Spotify no permite esta acción ahora: ' + e.message);
    else if (e.status === 404) toast('No hay ningún dispositivo de Spotify activo. Abre Spotify y dale a play.');
    else toast('No se pudo: ' + e.message);
    setTimeout(poll, 300);
  }
}
function bindControls() {
  $('play').onclick = () => control(() => api(S.playing ? '/me/player/pause' : '/me/player/play', { method: 'PUT' }), () => {
    S.progress = position() - offset(); S.stamp = performance.now(); S.playing = !S.playing; $('play').textContent = S.playing ? '⏸' : '▶';
  });
  $('next').onclick = () => control(() => api('/me/player/next', { method: 'POST' }));
  $('prev').onclick = () => control(() => api('/me/player/previous', { method: 'POST' }));
  let volT, volWarned = false;
  $('vol').oninput = () => {
    $('volVal').textContent = $('vol').value; S.volLock = Date.now() + 4000;
    clearTimeout(volT);
    volT = setTimeout(async () => {
      try { await api('/me/player/volume?volume_percent=' + $('vol').value, { method: 'PUT' }); }
      catch (e) {
        if (!volWarned) { volWarned = true; toast(e.status === 403 ? 'Spotify no deja cambiar el volumen de este aparato desde fuera (pasa con el iPhone). Usa los botones laterales.' : 'No se pudo cambiar el volumen: ' + e.message, 8000); }
      }
    }, 250);
  };
  $('followBtn').onclick = () => setFollow(true);
  $('closeFollow').onclick = () => setFollow(false);
}
function setFollow(on) {
  S.follow = on; $('now').hidden = on; $('follow').hidden = !on; S.cur = -1;
  if (on) { layoutLyrics(true); try { navigator.wakeLock?.request('screen').then((l) => (S.wake = l)).catch(() => {}); } catch {} }
  else { S.wake?.release?.(); S.wake = null; }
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
  // reparto de tiempo por palabra según su longitud
  lines.forEach((l, i) => {
    const next = lines[i + 1]?.t ?? l.t + 6000;
    const words = l.text ? l.text.split(/\s+/) : [];
    const span = Math.min(next - l.t, Math.max(1200, words.join('').length * 75 + words.length * 140));
    const weights = words.map((w) => w.length + 2), total = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    l.end = l.t + span;
    l.words = words.map((w, k) => { const s = l.t + (acc / total) * span; acc += weights[k]; return { w, s, e: l.t + (acc / total) * span }; });
  });
  return lines;
}

async function loadLyrics(t) {
  let data = null;
  try { data = await fetchLyrics(t); } catch {}
  if (!S.track || S.track.id !== t.id) return;
  if (!data) { renderLyricsMsg('No he encontrado la letra de esta canción.'); return; }
  if (data.instrumental) { renderLyricsMsg('♪ Canción instrumental ♪'); return; }
  if (!data.synced) {
    S.lyrics = null;
    $('lyrics').innerHTML = '<div class="inner plain">' + data.plain.split('\n').map((l) => `<p class="line">${esc(l) || '&nbsp;'}</p>`).join('') + '</div><p class="small" style="text-align:center">Letra sin sincronizar</p>';
    $('lyrics').classList.add('scroll');
    return;
  }
  S.lyrics = parseLRC(data.synced);
  renderLyrics();
  translateLyrics(t);
}

function renderLyricsMsg(msg) { S.lyrics = null; $('lyrics').classList.remove('scroll'); $('lyrics').innerHTML = `<p class="msg">${esc(msg)}</p>`; }

function renderLyrics() {
  $('lyrics').classList.remove('scroll');
  const html = S.lyrics.map((l, i) => `<p class="line" data-i="${i}">${l.words.length ? l.words.map((w) => `<span class="w">${esc(w.w)}</span>`).join(' ') : '<span class="dots">♪ ♪ ♪</span>'}</p>`).join('');
  $('lyrics').innerHTML = `<div class="inner">${html}</div>`;
  S.lineEls = [...$('lyrics').querySelectorAll('.line')];
  S.cur = -1;
  layoutLyrics(true);
}

function layoutLyrics(force) {
  if (!S.lyrics || !S.lineEls) return;
  const i = Math.max(0, S.cur);
  const el = S.lineEls[i]; if (!el) return;
  const box = $('lyrics').clientHeight;
  const inner = $('lyrics').firstElementChild;
  if (force) inner.style.transition = 'none';
  inner.style.transform = `translateY(${Math.round(box * 0.38 - el.offsetTop - el.offsetHeight / 2)}px)`;
  if (force) requestAnimationFrame(() => (inner.style.transition = ''));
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

/* ---------- bucle de animación ---------- */
function frame() {
  requestAnimationFrame(frame);
  if (!S.track) return;
  const pos = position();
  const pct = Math.min(100, (pos - offset()) / S.duration * 100) + '%';
  $('prog').style.width = $('fprog').style.width = pct;
  $('tCur').textContent = fmt(pos - offset());
  if (!S.lyrics || !S.follow) return;
  // línea actual
  let i = S.lyrics.length - 1;
  while (i >= 0 && S.lyrics[i].t > pos) i--;
  if (i !== S.cur) {
    const prev = S.cur; S.cur = i;
    S.lineEls.forEach((el, k) => { el.classList.toggle('cur', k === i); el.classList.toggle('past', k < i); });
    if (prev >= 0 && S.lineEls[prev]) S.lineEls[prev].querySelectorAll('.w').forEach((w) => w.style.removeProperty('--p'));
    layoutLyrics(Math.abs(i - prev) > 3);
  }
  // relleno palabra a palabra
  if (i >= 0) {
    const l = S.lyrics[i], spans = S.lineEls[i].children;
    for (let k = 0; k < l.words.length; k++) {
      const w = l.words[k];
      const p = pos <= w.s ? 0 : pos >= w.e ? 100 : ((pos - w.s) / (w.e - w.s)) * 100;
      spans[k].style.setProperty('--p', p.toFixed(1) + '%');
    }
  }
  // traducción
  if (S.trans && S.trans.lang !== 'es' && S.transShown !== i) {
    S.transShown = i;
    const find = (from) => { for (let k = from; k < S.lyrics.length; k++) if (S.trans.lines[k]) return S.trans.lines[k]; return ''; };
    $('tNow').textContent = i >= 0 ? (S.trans.lines[i] || (S.lyrics[i].text ? '' : '♪')) : '';
    $('tNext').textContent = find(i + 1);
  }
}

/* ---------- menú ---------- */
function bindMenu() {
  const fs = LS.get('fs', 30); document.documentElement.style.setProperty('--fs', fs + 'px'); $('fsize').value = fs;
  const showOff = () => ($('offVal').textContent = (offset() / 1000).toFixed(2).replace('.', ',') + ' s');
  showOff();
  $('menuBtn').onclick = () => $('menu').showModal();
  $('closeMenu').onclick = () => $('menu').close();
  $('offMinus').onclick = () => { LS.set('offset', offset() - 250); showOff(); };
  $('offPlus').onclick = () => { LS.set('offset', offset() + 250); showOff(); };
  $('trOn').checked = LS.get('trOn', true);
  $('trOn').onchange = () => { LS.set('trOn', $('trOn').checked); S.trans = null; $('tNow').textContent = ''; $('tNext').textContent = ''; if (S.track) translateLyrics(S.track); };
  $('fsize').oninput = () => { LS.set('fs', +$('fsize').value); document.documentElement.style.setProperty('--fs', $('fsize').value + 'px'); layoutLyrics(true); };
  $('logout').onclick = () => { LS.del('tok'); $('menu').close(); clearTimeout(pollTimer); show('login'); };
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
  window.addEventListener('resize', () => layoutLyrics(true));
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
