/* Letra Viva · Aprender inglés con la canción.
   Saca de la letra las palabras útiles (sin las muy comunes), las traduce con diccionario
   (tipo de palabra, otros significados, ejemplo), detecta jerga y verbos con partícula,
   y prepara tarjetas para practicar. Todo gratis y en el propio móvil. */
'use strict';
(function () {
  const STOP = new Set(('a about above after again against all am an and any are as at be because been before being below between both but by ' +
    'can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into ' +
    'is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so ' +
    'some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what ' +
    'when where which while who whom why will with would you your yours yourself yourselves im ive id ill dont doesnt didnt cant wont isnt arent ' +
    'wasnt werent aint youre youve youll youd hes shes its were theyre theyve weve thats theres whats lets gonna wanna gotta yeah yea yeh oh ooh ' +
    'ohh ah uh uhh huh hey yo ayy ay la na da woah whoa mm mmm hmm ha haha like got get one two say said know go goin going gone come came make ' +
    'made let way thing things still even ever never back yes okay ok baby babe also every much many really well cause cuz cos bout em ya yall ' +
    'imma ima ion dat dem dis tho though gon finna tryna oughta lil').split(/\s+/));

  // Jerga y formas coloquiales frecuentes en canciones (rap UK/US, pop)
  const SLANG = {
    wanna: ['want to', 'querer (quiero / quieres…)', 'I wanna go = quiero ir'],
    gonna: ['going to', 'ir a (futuro)', "I'm gonna win = voy a ganar"],
    gotta: ['got to / have to', 'tener que', 'I gotta go = me tengo que ir'],
    "ain't": ["am not / isn't / haven't", 'no es / no tengo / no estoy', "It ain't easy = no es fácil"],
    "'cause": ['because', 'porque', "'cause I love you = porque te quiero"],
    cuz: ['because', 'porque', ''],
    lemme: ['let me', 'déjame', 'lemme see = déjame ver'],
    gimme: ['give me', 'dame', 'gimme that = dame eso'],
    tryna: ['trying to', 'intentando', "I'm tryna sleep = intento dormir"],
    finna: ['fixing to / about to', 'a punto de', "I'm finna leave = estoy a punto de irme"],
    imma: ["I'm going to", 'voy a', 'Imma call you = te voy a llamar'],
    kinda: ['kind of', 'un poco / como que', "I'm kinda tired = estoy un poco cansado"],
    outta: ['out of', 'fuera de', 'get outta here = sal de aquí'],
    dunno: ["don't know", 'no sé', ''],
    lil: ['little', 'pequeño/a', 'lil bro = hermanito'],
    "y'all": ['you all', 'vosotros / todos', ''],
    ya: ['you / your', 'tú / te / tu', 'see ya = nos vemos'],
    em: ['them', 'los / las / ellos', 'get em = a por ellos'],
    bout: ['about', 'sobre / acerca de', "what you talkin' bout = de qué hablas"],
    innit: ["isn't it (UK)", '¿verdad?, ¿no?', "It's cold, innit = hace frío, ¿no?"],
    mandem: ['the men / my friends (UK)', 'los colegas, la peña', ''],
    bruv: ['brother (UK)', 'tío, hermano', ''],
    bro: ['brother', 'tío, hermano', ''],
    fam: ['family / close friend', 'familia, colega', ''],
    peng: ['attractive (UK)', 'guapo/a, que está muy bien', ''],
    ting: ['thing / girl (UK)', 'cosa / chica', ''],
    bare: ['a lot of (UK)', 'mucho, un montón', 'bare money = un montón de dinero'],
    mad: ['very / crazy', 'muy / loco', 'mad cold = muy frío'],
    wagwan: ["what's going on (UK)", '¿qué pasa?, ¿qué tal?', ''],
    shawty: ['girl / attractive girl', 'chica, nena', ''],
    homie: ['close friend', 'colega, amigo', ''],
    dope: ['great / cool', 'genial', ''],
    lit: ['amazing / exciting', 'brutal, increíble', ''],
    drip: ['style / fashion', 'estilo, la ropa que llevas', ''],
    flex: ['show off', 'presumir, fardar', ''],
    opps: ['opponents / enemies', 'enemigos, rivales', ''],
    bands: ['stacks of money', 'fajos de billetes', ''],
    racks: ['thousands of dollars', 'miles (de dinero)', ''],
    whip: ['car', 'coche', ''],
    crib: ['house / home', 'casa', ''],
    ice: ['diamonds / jewellery', 'joyas, diamantes', ''],
    cap: ['lie', 'mentira', 'no cap = sin mentir, en serio'],
    vibe: ['feeling / atmosphere', 'ambiente, rollo, buena onda', ''],
    lowkey: ['secretly / a bit', 'en secreto / un poco', ''],
    highkey: ['openly / very', 'claramente / mucho', ''],
    goat: ['greatest of all time', 'el mejor de la historia', ''],
    plug: ['dealer / contact', 'el contacto, el proveedor', ''],
    link: ['meet up (UK)', 'quedar', ''],
    gassed: ['excited / hyped (UK)', 'emocionado, subido', ''],
    sprinter: ['Mercedes van (UK slang) / runner', 'furgoneta Mercedes / velocista', ''],
  };
  const PARTICLES = 'up|out|back|down|off|away|over|around|about';

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LSget = (k) => { try { return JSON.parse(localStorage.getItem('lv_' + k)); } catch { return null; } };
  const LSset = (k, v) => { try { localStorage.setItem('lv_' + k, JSON.stringify(v)); } catch {} };

  async function gtxText(text) {
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=' + encodeURIComponent(text));
    if (!r.ok) throw new Error('gtx');
    const j = await r.json();
    return (j[0] || []).map((s) => s[0] || '').join('');
  }

  // Traducción + diccionario de una palabra (tipo, otros significados, forma base, ejemplo)
  async function wordInfo(word) {
    const key = 'w2_' + word; const c = LSget(key); if (c) return c;
    let info = { tr: '', pos: '', alts: [], base: '', ex: '' };
    try {
      const u = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&hl=es&dj=1&dt=t&dt=bd&dt=ex&q=' + encodeURIComponent(word);
      const r = await fetch(u);
      if (!r.ok) throw new Error('gtx');
      const j = await r.json();
      info.tr = (j.sentences || []).map((s) => s.trans || '').join('').trim();
      const d = (j.dict || [])[0];
      if (d) {
        info.pos = d.pos || '';
        info.base = d.base_form && d.base_form !== word ? d.base_form : '';
        const alts = [];
        for (const e of j.dict) for (const t of e.terms || []) if (!alts.includes(t) && t.toLowerCase() !== info.tr.toLowerCase()) alts.push(t);
        info.alts = alts.slice(0, 4);
      }
      const ex = j.examples?.example?.[0]?.text;
      if (ex) info.ex = ex.replace(/<[^>]+>/g, '');
    } catch {
      try {
        const r = await fetch('https://api.mymemory.translated.net/get?' + new URLSearchParams({ q: word, langpair: 'en|es' }));
        info.tr = (await r.json()).responseData?.translatedText || '';
      } catch {}
    }
    if (info.tr) LSset(key, info);
    return info;
  }

  function group(pos) {
    const p = (pos || '').toLowerCase();
    if (/verb/.test(p)) return 'Verbos';
    if (/sustantivo|noun|nombre/.test(p)) return 'Sustantivos';
    if (/adjetivo|adjective/.test(p)) return 'Adjetivos';
    return 'Otras palabras';
  }

  // Analiza la letra: devuelve palabras candidatas, jerga y verbos con partícula
  function analyze(lines) {
    const words = new Map(), slang = new Map(), phr = new Map();
    lines.forEach((line, li) => {
      if (!line) return;
      const low = line.toLowerCase().replace(/[’‘`]/g, "'");
      for (const m of low.matchAll(/[a-z']+/g)) {
        let w = m[0];
        if (SLANG[w] || SLANG[w.replace(/^'+|'+$/g, '')]) {
          const k = SLANG[w] ? w : w.replace(/^'+|'+$/g, '');
          if (!slang.has(k)) slang.set(k, { w: k, n: 0, line: li }); slang.get(k).n++;
          continue;
        }
        w = w.replace(/^'+|'+$/g, '');
        if (/in'$/.test(m[0])) w = w + 'g'; // runnin' -> running
        const plain = w.replace(/'/g, '');
        if (plain.length < 3 || STOP.has(plain) || STOP.has(w)) continue;
        if (!words.has(w)) words.set(w, { w, n: 0, line: li }); words.get(w).n++;
      }
      const re = new RegExp(`\\b([a-z]{3,})\\s+(?:(it|me|you|them|her|him|us|this|that)\\s+)?(${PARTICLES})\\b`, 'g');
      for (const m of low.matchAll(re)) {
        if (STOP.has(m[1]) || /ing$/.test(m[1]) && STOP.has(m[1].slice(0, -3))) continue;
        const k = m[0];
        if (!phr.has(k)) phr.set(k, { w: k, n: 0, line: li }); phr.get(k).n++;
      }
    });
    const top = [...words.values()].sort((a, b) => b.n - a.n || b.w.length - a.w.length).slice(0, 26);
    return { top, slang: [...slang.values()], phr: [...phr.values()].slice(0, 10) };
  }

  const mark = (line, w) => esc(line).replace(new RegExp(`\\b(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/g$/, "g?'?")})\\b`, 'i'), '<mark>$1</mark>');

  // Prepara la lección completa (con caché por canción)
  async function build(track, lines, trLines, onProgress) {
    const key = 'lesson3_' + track.id; const c = LSget(key); if (c) return c;
    const a = analyze(lines);
    const vocab = new Array(a.top.length);
    let done = 0, idx = 0;
    const worker = async () => {
      while (idx < a.top.length) {
        const k = idx++, it = a.top[k];
        const info = await wordInfo(it.w);
        vocab[k] = { ...it, ...info, lineEn: lines[it.line], lineEs: trLines?.[it.line] || '' };
        onProgress?.(++done, a.top.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    // traducir los ejemplos del diccionario y los verbos con partícula, de una vez
    const toTr = [...vocab.filter((v) => v.ex).map((v) => v.ex), ...a.phr.map((p) => p.w)];
    let trs = [];
    if (toTr.length) { try { trs = (await gtxText(toTr.join('\n'))).split('\n'); } catch {} }
    if (trs.length === toTr.length) {
      let k = 0;
      for (const v of vocab) if (v.ex) v.exEs = trs[k++];
      for (const p of a.phr) p.es = trs[k++];
    }
    const lesson = {
      vocab: vocab.filter((v) => v && v.tr && v.tr.toLowerCase() !== v.w.toLowerCase()),
      slang: a.slang.map((s) => ({ ...s, en: SLANG[s.w][0], es: SLANG[s.w][1], ej: SLANG[s.w][2], lineEn: lines[s.line], lineEs: trLines?.[s.line] || '' })),
      phr: a.phr.map((p) => ({ ...p, lineEn: lines[p.line], lineEs: trLines?.[p.line] || '' })),
    };
    if (lesson.vocab.length) LSset(key, lesson);
    return lesson;
  }

  // ---------- pintar ----------
  function card(v) {
    return `<article class="card">
      <div class="crow"><b class="en">${esc(v.w)}</b>${v.base ? `<span class="base">(de <b>${esc(v.base)}</b>)</span>` : ''}${v.pos ? `<span class="chip">${esc(v.pos)}</span>` : ''}<span class="cnt">×${v.n}</span></div>
      <p class="es">${esc(v.tr)}</p>
      ${v.alts?.length ? `<p class="alts">También: ${esc(v.alts.join(', '))}</p>` : ''}
      <p class="ctx">«${mark(v.lineEn, v.w)}»${v.lineEs ? `<br><span>→ «${esc(v.lineEs)}»</span>` : ''}</p>
      ${v.ex ? `<p class="ex">Otro ejemplo: <i>${esc(v.ex)}</i>${v.exEs ? ` → ${esc(v.exEs)}` : ''}</p>` : ''}
    </article>`;
  }

  function renderVocab(el, L) {
    if (!L.vocab.length) { el.innerHTML = '<p class="msg">No he podido preparar el vocabulario (¿sin conexión?).</p>'; return; }
    const groups = {};
    for (const v of L.vocab) (groups[group(v.pos)] ||= []).push(v);
    const order = ['Verbos', 'Sustantivos', 'Adjetivos', 'Otras palabras'];
    el.innerHTML = `<p class="note">${L.vocab.length} palabras útiles de esta canción, ordenadas por lo que más se repiten. Debajo de cada una: cómo se usa en la canción y otro ejemplo.</p>` +
      order.filter((g) => groups[g]).map((g) => `<h3>${g}</h3>` + groups[g].map(card).join('')).join('');
  }

  function renderExpr(el, L) {
    let h = '';
    if (L.slang.length) {
      h += '<h3>Jerga y palabras coloquiales</h3>' + L.slang.map((s) => `<article class="card">
        <div class="crow"><b class="en">${esc(s.w)}</b><span class="chip">= ${esc(s.en)}</span><span class="cnt">×${s.n}</span></div>
        <p class="es">${esc(s.es)}</p>
        ${s.ej ? `<p class="ex">Ejemplo: <i>${esc(s.ej)}</i></p>` : ''}
        <p class="ctx">«${mark(s.lineEn, s.w)}»${s.lineEs ? `<br><span>→ «${esc(s.lineEs)}»</span>` : ''}</p></article>`).join('');
    }
    if (L.phr.length) {
      h += '<h3>Verbos con partícula (phrasal verbs)</h3><p class="note">En inglés, un verbo + "up/out/back/down…" cambia de significado. Apréndelos enteros.</p>' +
        L.phr.map((p) => `<article class="card"><div class="crow"><b class="en">${esc(p.w)}</b><span class="cnt">×${p.n}</span></div>
        ${p.es ? `<p class="es">${esc(p.es)}</p>` : ''}
        <p class="ctx">«${mark(p.lineEn, p.w.split(' ')[0])}»${p.lineEs ? `<br><span>→ «${esc(p.lineEs)}»</span>` : ''}</p></article>`).join('');
    }
    el.innerHTML = h || '<p class="msg">Esta canción no tiene jerga ni verbos con partícula que destacar. Mira la pestaña Palabras.</p>';
  }

  function renderQuiz(el, L) {
    const pool = [...L.vocab, ...L.slang.map((s) => ({ w: s.w, tr: s.es, lineEn: s.lineEn }))];
    if (!pool.length) { el.innerHTML = '<p class="msg">No hay palabras para practicar.</p>'; return; }
    const deck = pool.sort(() => Math.random() - 0.5).slice(0, 15);
    let i = 0, ok = 0;
    const draw = (show) => {
      if (i >= deck.length) {
        el.innerHTML = `<div class="quiz"><div class="qcard"><b class="en">${ok}/${deck.length}</b><p class="es">${ok >= deck.length * 0.8 ? '¡Muy bien! 🔥' : 'Sigue practicando 💪'}</p></div><button class="big" id="qAgain">Otra vez</button></div>`;
        el.querySelector('#qAgain').onclick = () => renderQuiz(el, L);
        return;
      }
      const v = deck[i];
      el.innerHTML = `<div class="quiz"><p class="qprog">${i + 1} / ${deck.length} · aciertos ${ok}</p>
        <div class="qcard"><b class="en">${esc(v.w)}</b>
        <p class="ctx">«${mark(v.lineEn || '', v.w)}»</p>
        ${show ? `<p class="es">${esc(v.tr)}</p>` : '<p class="alts">¿Qué significa?</p>'}</div>
        ${show ? '<div class="qrow"><button class="big alt" id="qNo">↺ Repasar</button><button class="big" id="qYes">✓ Lo sabía</button></div>'
               : '<button class="big" id="qShow">Ver significado</button>'}</div>`;
      if (show) {
        el.querySelector('#qYes').onclick = () => { ok++; i++; draw(false); };
        el.querySelector('#qNo').onclick = () => { deck.push(v); i++; draw(false); };
      } else el.querySelector('#qShow').onclick = () => draw(true);
    };
    draw(false);
  }


  // ================= Lecciones estilo Duolingo =================
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const escRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const FILL_ES = ['casa', 'tiempo', 'noche', 'dinero', 'amigo', 'correr', 'sentir', 'ciudad', 'fuego', 'calle', 'coche', 'hablar', 'mirar', 'vida'];
  const FILL_EN = ['house', 'time', 'night', 'money', 'friend', 'run', 'feel', 'city', 'fire', 'street', 'car', 'talk', 'look', 'life'];
  const short = (t) => String(t).split(/\s*[;(]/)[0].trim();

  function makeItems(L) {
    const seen = new Set(), items = [];
    const add = (o) => {
      if (!o.tr || !o.w) return;
      const k = short(o.tr).toLowerCase();
      if (!k || seen.has(k) || k === o.w.toLowerCase()) return;
      seen.add(k); items.push({ ...o, tr: short(o.tr) });
    };
    const v = L.vocab.map((x) => ({ w: x.w, tr: x.tr, lineEn: x.lineEn, lineEs: x.lineEs, kind: group(x.pos).replace(/s$/, '').replace('Otras palabra', 'Palabra') }));
    const sl = L.slang.map((x) => ({ w: x.w, tr: x.es, lineEn: x.lineEn, lineEs: x.lineEs, kind: 'Jerga', note: x.en }));
    const ph = L.phr.filter((x) => x.es).map((x) => ({ w: x.w, tr: x.es, lineEn: x.lineEn, lineEs: x.lineEs, kind: 'Phrasal verb' }));
    // mezcla: 3 palabras, 1 jerga o expresión…
    const extra = [...sl, ...ph];
    let i = 0;
    for (const x of v) { add(x); if (++i % 3 === 0 && extra.length) add(extra.shift()); }
    extra.forEach(add);
    return items.slice(0, 24);
  }

  function makeCourse(L) {
    const items = makeItems(L);
    const n = Math.max(1, Math.min(6, Math.ceil(items.length / 4)));
    const per = Math.ceil(items.length / n);
    const lessons = [];
    for (let k = 0; k < n; k++) { const part = items.slice(k * per, (k + 1) * per); if (part.length) lessons.push(part); }
    return { items, lessons };
  }

  function opts(correct, pool, filler) {
    const o = [correct], low = (x) => String(x).toLowerCase();
    for (const p of shuffle(pool.filter((x) => x && low(x) !== low(correct)))) { if (o.length >= 4) break; if (!o.some((y) => low(y) === low(p))) o.push(p); }
    for (const f of shuffle([...filler])) { if (o.length >= 4) break; if (!o.some((y) => low(y) === low(f))) o.push(f); }
    return shuffle(o);
  }

  function exercise(type, it, all, lineTrs) {
    if (type === 'meaning') return { type, title: '¿Qué significa?', big: it.w, line: it.lineEn, mark: it.w, answer: it.tr, options: opts(it.tr, all.map((x) => x.tr), FILL_ES) };
    if (type === 'reverse') return { type, title: '¿Cómo se dice en inglés?', big: it.tr, answer: it.w, options: opts(it.w, all.map((x) => x.w), FILL_EN) };
    if (type === 'fill') {
      const re = new RegExp(`\\b${escRe(it.w)}\\b`, 'i');
      if (!it.lineEn || !re.test(it.lineEn)) return null;
      return { type, title: 'Completa la frase de la canción', line: it.lineEn.replace(re, '_____'), sub: it.lineEs, answer: it.w, options: opts(it.w, all.map((x) => x.w), FILL_EN) };
    }
    if (type === 'phrase') {
      const pool = [...new Set(lineTrs.filter((t) => t && t !== it.lineEs))];
      if (!it.lineEs || pool.length < 3) return null;
      return { type, title: '¿Qué significa esta frase?', line: it.lineEn, mark: it.w, answer: it.lineEs, options: opts(it.lineEs, pool, []) };
    }
    return null;
  }
  const anyOf = (types, it, all, tr) => { for (const t of types) { const e = exercise(t, it, all, tr); if (e) return e; } return exercise('meaning', it, all, tr); };

  function lessonSteps(lessonItems, all, tr) {
    const steps = [], later = [];
    for (const it of lessonItems) {
      steps.push({ type: 'intro', it }, exercise('meaning', it, all, tr));
      later.push(anyOf(shuffle(['fill', 'phrase', 'reverse']), it, all, tr));
    }
    return [...steps, ...shuffle(later)];
  }
  function examSteps(all, tr) {
    return shuffle([...all]).slice(0, 10).map((it) => anyOf(shuffle(['meaning', 'reverse', 'fill', 'phrase']), it, all, tr));
  }

  const progKey = (id) => 'prog_' + id;
  const getProg = (id) => LSget(progKey(id)) || { done: [], exam: 0, xp: 0 };

  // canciones en castellano: aprender inglés con frases de la canción (ES → EN)
  function makePhraseCourse(P) {
    const seen = new Set(), items = [];
    P.es.forEach((es, i) => {
      const en = (P.en[i] || '').trim(), k = (es || '').toLowerCase().trim();
      if (!es || !en || seen.has(k) || es.length < 10 || es.length > 90 || en.toLowerCase() === k) return;
      seen.add(k); items.push({ w: es, tr: en, kind: 'Frase', short: es.split(/\s+/).slice(0, 3).join(' ') + '…' });
    });
    const its = items.slice(0, 24), n = Math.max(1, Math.min(6, Math.ceil(its.length / 4)));
    const lessons = [...Array(n)].map((_, k) => its.slice(Math.round((k * its.length) / n), Math.round(((k + 1) * its.length) / n))).filter((l) => l.length);
    return { items: its, lessons };
  }
  const EN_FILL = ['you', 'love', 'night', 'baby', 'want', 'never', 'always', 'heart', 'money', 'girl', 'time', 'feel'];
  function phraseEx(type, it, all) {
    const others = all.filter((x) => x !== it);
    if (type === 'toEn') return { type, title: '¿Cómo se dice en inglés?', line: it.w, options: opts(it.tr, others.map((x) => x.tr), []), answer: it.tr };
    if (type === 'toEs') return { type, title: '¿Qué significa esta frase?', line: it.tr, options: opts(it.w, others.map((x) => x.w), []), answer: it.w };
    if (type === 'fill') {
      const words = it.tr.split(/\s+/).map((w) => w.replace(/[^A-Za-z']/g, '')).filter((w) => w.length > 3);
      if (!words.length) return null;
      const w = words.sort((a, b) => b.length - a.length)[0];
      const pool = others.flatMap((x) => x.tr.split(/\s+/).map((y) => y.replace(/[^A-Za-z']/g, '').toLowerCase())).filter((y) => y.length > 3 && y !== w.toLowerCase());
      return { type, title: 'Completa en inglés', line: it.tr.replace(new RegExp(`\\b${escRe(w)}\\b`), '_____'), sub: it.w, options: opts(w.toLowerCase(), [...new Set(pool)], EN_FILL), answer: w.toLowerCase() };
    }
  }
  const phraseAny = (types, it, all) => { for (const t of types) { const e = phraseEx(t, it, all); if (e) return e; } return phraseEx('toEn', it, all); };
  function phraseSteps(les, all) {
    const s = les.map((it) => ({ type: 'intro', it }));
    les.forEach((it) => s.push(phraseEx('toEn', it, all)));
    shuffle(les.map((it, k) => phraseAny(k % 2 ? ['fill', 'toEs'] : ['toEs', 'fill'], it, all))).forEach((x) => s.push(x));
    return s;
  }
  const phraseExam = (all) => shuffle([...all]).slice(0, 10).map((it, k) => phraseAny([['toEn', 'toEs', 'fill'][k % 3]], it, all));
  function renderPhrases(el, P) {
    const C = makePhraseCourse(P);
    el.innerHTML = C.items.length ? `<p class="small" style="margin:4px 4px 14px">Frases de la canción y cómo se dicen en inglés.</p>` + C.items.map((it) => `<div class="card"><p class="es" style="margin:0 0 6px">${esc(it.w)}</p><b style="font-size:19px">${esc(it.tr)}</b></div>`).join('')
      : '<p class="msg">Todavía no tengo la traducción de esta canción.</p>';
  }

  function renderCourse(el, L, trackId, trLines, phrase) {
    const C = phrase ? makePhraseCourse(phrase) : makeCourse(L);
    const stepsFor = (k) => (phrase ? phraseSteps(C.lessons[k], C.items) : lessonSteps(C.lessons[k], C.items, trLines));
    const examFor = () => (phrase ? phraseExam(C.items) : examSteps(C.items, trLines));
    if (!C.items.length) { el.innerHTML = '<p class="msg">No hay suficientes palabras para preparar lecciones.</p>'; return; }
    const P = getProg(trackId);
    const allDone = C.lessons.every((_, k) => P.done.includes(k));
    const firstOpen = C.lessons.findIndex((_, k) => !P.done.includes(k));
    let h = `<div class="xp"><span>⭐ <b>${P.xp}</b> XP</span><span>✅ ${P.done.length}/${C.lessons.length} lecciones</span>${P.exam ? `<span>🏆 ${P.exam}/10</span>` : ''}</div><div class="path">`;
    C.lessons.forEach((les, k) => {
      const st = P.done.includes(k) ? 'done' : k === firstOpen ? 'now' : 'locked';
      h += `<div class="node ${st}"><button class="bubble" data-l="${k}" ${st === 'locked' ? 'disabled aria-disabled="true"' : ''} aria-label="Lección ${k + 1}">${st === 'done' ? '✓' : st === 'now' ? '★' : '🔒'}</button>
        <span class="nlabel">Lección ${k + 1}</span><span class="nsub">${esc(les.map((x) => x.short || x.w).join(' · '))}</span></div>`;
    });
    h += `<div class="node exam ${allDone ? 'open' : ''} ${P.exam >= 8 ? 'passed' : ''}"><button class="bubble" data-exam="1" ${allDone ? '' : 'disabled'} aria-label="Examen final">${allDone ? '🏆' : '🔒'}</button>
      <span class="nlabel">Examen final</span><span class="nsub">${allDone ? '10 preguntas. Apruebas con 8.' : 'Termina las lecciones para desbloquearlo'}</span></div></div>`;
    el.innerHTML = h;
    el.querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => {
      const k = +b.dataset.l;
      run(el, stepsFor(k), false, (pct) => {
        const p = getProg(trackId); if (!p.done.includes(k)) p.done.push(k); p.xp += 10 + Math.round(pct / 10); LSset(progKey(trackId), p);
        return { emoji: '🎉', title: '¡Lección completada!', score: pct + '%', sub: `Aciertos a la primera · +${10 + Math.round(pct / 10)} XP` };
      }, () => renderCourse(el, L, trackId, trLines, phrase));
    }));
    const ex = el.querySelector('[data-exam]');
    if (ex) ex.onclick = () => run(el, examFor(), true, (pct, ok, total) => {
      const p = getProg(trackId); const nota = Math.round((ok / total) * 10); p.exam = Math.max(p.exam, nota); if (nota >= 8) p.xp += 30; LSset(progKey(trackId), p);
      return nota >= 8 ? { emoji: '🏆', title: '¡Aprobado!', score: `${nota}/10`, sub: (phrase ? 'Ya sabes decir las frases de esta canción en inglés.' : 'Has aprendido el vocabulario de esta canción.') + ' +30 XP' }
        : { emoji: '📚', title: 'Casi…', score: `${nota}/10`, sub: 'Repasa las lecciones y vuelve a intentarlo. Necesitas 8.' };
    }, () => renderCourse(el, L, trackId, trLines, phrase));
  }

  // Ejecuta una lección o el examen: elegir → Comprobar → Continuar; en las lecciones los fallos se repiten al final
  function run(el, steps, exam, onFinish, onExit) {
    const queue = steps.filter(Boolean);
    let i = 0, ok = 0, answered = 0;
    const firstTry = new Set();
    const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch {} };
    const draw = () => {
      el.scrollTop = 0;
      if (i >= queue.length) return finish();
      const s = queue[i], pct = Math.round((i / queue.length) * 100);
      let h = `<div class="lsn"><div class="lsn-top"><button class="icon pill" id="lx" aria-label="Salir">✕</button><div class="pbar"><div style="width:${pct}%"></div></div></div>`;
      if (s.type === 'intro') {
        const it = s.it;
        h += `<p class="tlabel">Nueva ${it.kind === 'Frase' ? 'frase' : it.kind === 'Jerga' ? 'expresión de jerga' : it.kind === 'Phrasal verb' ? 'expresión' : 'palabra'}</p>
          <div class="newword"><span class="chip" style="align-self:flex-start">${esc(it.kind)}</span>${it.kind === 'Frase' ? `<p class="qline" style="margin:4px 0">${esc(it.w)}</p><p class="tlabel" style="margin:6px 0 0">En inglés:</p><b class="qbig" style="font-size:25px;line-height:1.25">${esc(it.tr)}</b>` : `<b class="qbig">${esc(it.w)}</b>
          <p class="es">${esc(it.tr)}</p>`}${it.note ? `<p class="alts">= ${esc(it.note)}</p>` : ''}
          ${it.lineEn ? `<p class="ctx">«${mark(it.lineEn, it.w)}»${it.lineEs ? `<br><span>→ «${esc(it.lineEs)}»</span>` : ''}</p>` : ''}</div>
          <div class="lsn-foot"><button class="big" id="go">Continuar</button></div></div>`;
        el.innerHTML = h;
        el.querySelector('#go').onclick = () => { i++; draw(); };
      } else {
        h += `<p class="qtitle">${esc(s.title)}</p>${s.big ? `<b class="qbig">${esc(s.big)}</b>` : ''}
          ${s.line ? `<p class="qline">${s.mark ? mark(s.line, s.mark) : esc(s.line)}</p>` : ''}${s.sub && s.type === 'fill' ? `<p class="qsub">Pista: «${esc(s.sub)}»</p>` : ''}
          <div class="opts">${s.options.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join('')}</div>
          <div class="lsn-foot" id="foot"><button class="big" id="chk" disabled>Comprobar</button></div></div>`;
        el.innerHTML = h;
        let pick = null;
        el.querySelectorAll('.opt').forEach((b) => (b.onclick = () => {
          if (el.querySelector('#chk')?.dataset.done) return;
          el.querySelectorAll('.opt').forEach((x) => x.classList.remove('sel'));
          b.classList.add('sel'); pick = s.options[+b.dataset.k]; el.querySelector('#chk').disabled = false;
        }));
        el.querySelector('#chk').onclick = function () {
          if (this.dataset.done) { i++; draw(); return; }
          this.dataset.done = '1';
          const good = pick === s.answer;
          answered++;
          if (!firstTry.has(s)) { firstTry.add(s); if (good) ok++; }
          el.querySelectorAll('.opt').forEach((x) => { const v = s.options[+x.dataset.k]; if (v === s.answer) x.classList.add('ok'); else if (x.classList.contains('sel')) x.classList.add('bad'); });
          if (!good && !exam) queue.push(s);
          buzz(good ? 15 : [30, 40, 30]);
          this.insertAdjacentHTML('beforebegin', good ? '<div class="fb ok"><b>¡Correcto! 🎉</b></div>' : `<div class="fb bad"><b>Respuesta correcta:</b>${esc(s.answer)}</div>`);
          this.textContent = 'Continuar';
        };
      }
      el.querySelector('#lx').onclick = onExit;
    };
    const finish = () => {
      const total = firstTry.size || 1, pct = Math.round((ok / total) * 100);
      const r = onFinish(pct, ok, total);
      el.innerHTML = `<div class="result"><div class="emoji">${r.emoji}</div><p class="qtitle">${r.title}</p><p class="score">${r.score}</p><p class="qsub">${esc(r.sub)}</p><button class="big" id="fin">Continuar</button></div>`;
      el.querySelector('#fin').onclick = onExit;
    };
    draw();
  }

  window.Learn = { build, analyze, renderVocab, renderExpr, renderQuiz, renderCourse, makeCourse, renderPhrases };
})();
