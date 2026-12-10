/* ==========================================================================
   Digvijay Mali · Vol. 01 — "swarm build" engine (vanilla JS, no deps)

   Five agent cursors build the real page in place. Blocks visible on load
   are drawn on a clock (the intro); everything else is scrubbed by scroll,
   frame by frame, and reverses when you scroll back up. Content is always
   real HTML underneath, so it stays readable for search engines and
   assistive tech; only the visuals are animated.
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- utilities ---------- */
  const root = document.documentElement;
  const qs = (s, el = document) => el.querySelector(s);
  const qsa = (s, el = document) => Array.from(el.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = {
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    out: (t) => 1 - Math.pow(1 - t, 3),
    back: (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2),
  };
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mqStrip = matchMedia('(min-width: 1000px) and (min-height: 680px)');
  const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

  let VW = innerWidth;
  let VH = innerHeight;
  const rectCache = new Map();
  const rectOf = (node) => {
    let r = rectCache.get(node);
    if (!r) { r = node.getBoundingClientRect(); rectCache.set(node, r); }
    return r;
  };

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  /* ---------- sound (opt-in, Web Audio) ---------- */
  const Sound = {
    on: false, ctx: null, buf: null, last: 0,
    notes: [659.25, 739.99, 830.61, 987.77, 1108.73], // E major pentatonic
    ensure() {
      if (this.ctx) return true;
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return false;
      this.ctx = new C();
      const len = Math.floor(this.ctx.sampleRate * 0.03);
      const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
      this.buf = b;
      return true;
    },
    key() {
      if (!this.on || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.last < 0.034) return;
      this.last = now;
      const s = this.ctx.createBufferSource();
      s.buffer = this.buf;
      s.playbackRate.value = 0.8 + Math.random() * 0.6;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 2200 + Math.random() * 1800; f.Q.value = 1.1;
      const g = this.ctx.createGain(); g.gain.value = 0.14;
      s.connect(f).connect(g).connect(this.ctx.destination);
      s.start();
    },
    tone(freq, dur, vol, type) {
      if (!this.on || !this.ctx) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    },
    pop() { this.tone(this.notes[(Math.random() * this.notes.length) | 0], 0.12, 0.05, 'triangle'); },
    thump() { this.tone(98, 0.18, 0.2, 'sine'); },
  };

  /* ---------- theme ---------- */
  const Theme = {
    btn: qs('.ctl-theme'),
    meta: qs('meta[name="theme-color"]'),
    get() { return root.dataset.theme === 'color' ? 'color' : 'ink'; },
    sync() {
      const c = this.get() === 'color';
      if (this.btn) {
        qs('.ctl-jp', this.btn).textContent = c ? '彩' : '墨';
        qs('.ctl-l', this.btn).textContent = c ? 'Colour' : 'Ink';
        this.btn.setAttribute('aria-label', c ? 'Switch to dark ink mode' : 'Switch to colour mode');
      }
      if (this.meta) this.meta.setAttribute('content', c ? '#f2eadb' : '#0c0c0e');
    },
    toggle() {
      const next = this.get() === 'color' ? 'ink' : 'color';
      const run = () => {
        root.dataset.theme = next;
        store.set('dm-theme', next);
        this.sync();
        Portrait.draw();
      };
      if (document.startViewTransition && !mqReduce.matches) {
        const r = this.btn.getBoundingClientRect();
        root.style.setProperty('--vt-x', `${r.left + r.width / 2}px`);
        root.style.setProperty('--vt-y', `${r.top + r.height / 2}px`);
        document.startViewTransition(run);
      } else run();
    },
  };

  /* ---------- halftone "diffusion" portrait ---------- */
  const Portrait = {
    cv: qs('.pf-canvas'), img: qs('.pf-img'), stepEl: qs('.pf-step b'),
    ctx: null, d: 1, L: null, ready: false,
    init() {
      if (!this.cv || !this.img) return;
      this.ctx = this.cv.getContext('2d');
      if (!this.ctx) return;
      const go = () => { this.ready = true; this.resize(); };
      if (this.img.complete && this.img.naturalWidth) go();
      else this.img.addEventListener('load', go, { once: true });
    },
    resize() {
      if (!this.ready) return;
      const r = this.cv.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      if (w < 4 || h < 4) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.cv.width = Math.round(w * dpr);
      this.cv.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cell = clamp(Math.round(w / 72), 4, 7);
      const cols = Math.ceil(w / cell);
      const rows = Math.ceil(h / cell);
      const off = el('canvas');
      off.width = cols; off.height = rows;
      const o = off.getContext('2d', { willReadFrequently: true });
      const iw = this.img.naturalWidth, ih = this.img.naturalHeight;
      const ir = iw / ih, cr = cols / rows;
      let sw, sh, sx, sy;
      if (ir > cr) { sh = ih; sw = sh * cr; sx = (iw - sw) * 0.42; sy = 0; } else { sw = iw; sh = sw / cr; sx = 0; sy = (ih - sh) * 0.2; }
      o.drawImage(this.img, sx, sy, sw, sh, 0, 0, cols, rows);
      let px;
      try { px = o.getImageData(0, 0, cols, rows).data; } catch (e) { return; }
      const n = cols * rows;
      this.L = new Float32Array(n); this.N = new Float32Array(n); this.A = new Float32Array(n);
      let seed = 1212;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < n; i++) {
        const l = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
        this.L[i] = Math.pow(clamp((l - 0.42) * 1.6 + 0.5), 0.85);
        this.N[i] = rnd();
        this.A[i] = rnd() * Math.PI * 2;
      }
      Object.assign(this, { w, h, cell, cols, rows });
      this.cv.closest('figure').classList.add('has-canvas');
      this.draw();
    },
    progress(d) { if (d === this.d) return; this.d = d; this.draw(); },
    draw() {
      if (!this.L) return;
      const { ctx, w, h, cell, cols, rows, d } = this;
      ctx.clearRect(0, 0, w, h);
      if (this.stepEl) this.stepEl.textContent = String(Math.round(d * 50)).padStart(2, '0');
      if (d <= 0) return;
      const cs = getComputedStyle(root);
      const ink = cs.getPropertyValue('--ink').trim() || '#ece7dc';
      const colour = root.dataset.theme === 'color';
      const noise = 1 - smooth(0.2, 0.96, d);
      const maxR = cell * 0.66;
      const pass = (fill, ox, oy, alpha, mult) => {
        ctx.fillStyle = fill; ctx.globalAlpha = alpha; ctx.beginPath();
        for (let j = 0; j < rows; j++) {
          const vis = clamp(d * 1.9 - (j / rows) * 0.9);
          if (vis <= 0) continue;
          for (let i = 0; i < cols; i++) {
            const k = j * cols + i;
            const tone = colour ? 1 - this.L[k] : this.L[k];
            const r = lerp(this.N[k] * 0.85, tone * mult, 1 - noise) * maxR * vis;
            if (r < 0.35) continue;
            const jx = Math.cos(this.A[k]) * noise * cell * 0.8;
            const jy = Math.sin(this.A[k]) * noise * cell * 0.8;
            const x = (i + 0.5) * cell + jx + ox;
            const y = (j + 0.5) * cell + jy + oy;
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, 6.2832);
          }
        }
        ctx.fill();
      };
      if (colour) {
        pass(cs.getPropertyValue('--cyan').trim(), 1.6, 1.1, 0.5, 0.95);
        pass(cs.getPropertyValue('--mag').trim(), -1.3, 0.7, 0.35, 0.8);
      }
      pass(ink, 0, 0, 1, 1);
      ctx.globalAlpha = 1;
    },
  };

  /* ---------- skills network edges (computed from live layout) ---------- */
  const Net = {
    root: qs('.net'), svg: qs('.net-edges'), edges: [], layers: [],
    init() {
      if (!this.root || !this.svg) return;
      const layerEls = qsa('.layer', this.root);
      this.layerEls = layerEls;
      this.layers = layerEls.map((l) => qsa('.node', l));
      const NS = 'http://www.w3.org/2000/svg';
      for (let li = 0; li < this.layers.length - 1; li++) {
        const A = this.layers[li], B = this.layers[li + 1];
        const seen = new Set();
        A.forEach((a, ai) => {
          const picks = [(ai * 2 + li) % B.length, (ai * 3 + 1 + li * 2) % B.length];
          for (const bi of picks) {
            if (seen.has(`${ai}-${bi}`)) continue;
            seen.add(`${ai}-${bi}`);
            const p = document.createElementNS(NS, 'path');
            this.svg.appendChild(p);
            this.edges.push({ a, b: B[bi], p, la: li });
          }
        });
        B.forEach((b, bi) => {
          if (this.edges.some((e) => e.b === b)) return;
          const p = document.createElementNS(NS, 'path');
          this.svg.appendChild(p);
          this.edges.push({ a: A[bi % A.length], b, p, la: li });
        });
      }
      const hot = (node, on) => {
        node.classList.toggle('hot', on);
        for (const e of this.edges) {
          if (e.a !== node && e.b !== node) continue;
          e.p.classList.toggle('hot', on);
          (e.a === node ? e.b : e.a).classList.toggle('hot', on);
        }
      };
      for (const n of this.layers.flat()) {
        n.addEventListener('pointerenter', () => hot(n, true));
        n.addEventListener('pointerleave', () => hot(n, false));
        n.addEventListener('focus', () => hot(n, true));
        n.addEventListener('blur', () => hot(n, false));
      }
    },
    pos(node) {
      let x = 0, y = 0, e = node;
      while (e && e !== this.root) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
      return { x, y, w: node.offsetWidth, h: node.offsetHeight };
    },
    layout() {
      if (!this.root || !this.svg) return;
      const W = this.root.offsetWidth, H = this.root.offsetHeight;
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const lp = this.layerEls.map((l) => this.pos(l));
      for (const e of this.edges) {
        const a = this.pos(e.a), b = this.pos(e.b);
        const A = lp[e.la], B = lp[e.la + 1];
        const vertical = B.y >= A.y + A.h - 4;
        let d;
        if (!vertical) {
          const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, mx = (x1 + x2) / 2;
          d = `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
        } else {
          const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y, my = (y1 + y2) / 2;
          d = `M${x1} ${y1}C${x1} ${my} ${x2} ${my} ${x2} ${y2}`;
        }
        e.p.setAttribute('d', d);
      }
    },
  };

  /* ---------- pinned horizontal strip (projects) ---------- */
  const strip = {
    sec: qs('.chapter-strip'), pin: qs('.strip-pin'), track: qs('.strip-track'),
    on: false, start: 0, end: 0, travel: 0, x: 0,
  };
  function layoutStrip() {
    if (!strip.sec) return;
    const want = mqStrip.matches && !mqReduce.matches;
    root.classList.toggle('strip-on', want);
    strip.on = want;
    strip.x = 0;
    strip.track.style.translate = '';
    if (!want) { strip.sec.style.removeProperty('--strip-h'); return; }
    const tw = Math.max(strip.track.scrollWidth, strip.track.offsetWidth);
    strip.travel = Math.max(0, tw - VW);
    strip.sec.style.setProperty('--strip-h', `${Math.round(VH + strip.travel)}px`);
    strip.start = strip.sec.getBoundingClientRect().top + scrollY;
    strip.end = strip.start + strip.travel;
  }
  function stripUpdate(sy) {
    if (!strip.on) return;
    const x = -clamp(sy - strip.start, 0, strip.travel);
    if (x !== strip.x) { strip.x = x; strip.track.style.translate = `${x.toFixed(1)}px 0px`; }
  }
  function revealInStrip(target) {
    if (!strip.on) return;
    const card = target.closest('.strip-track > li');
    if (!card) return;
    const xRest = card.getBoundingClientRect().left - strip.x;
    const want = strip.start + clamp(xRest - VW * 0.12, 0, strip.travel);
    if (Math.abs(want - scrollY) > 4) window.scrollTo({ top: want, behavior: 'instant' });
  }

  /* ---------- design-tool rulers shown during the intro ---------- */
  const Rulers = {
    x: qs('.ruler-x'), y: qs('.ruler-y'),
    build() {
      if (!this.x) return;
      const mk = (box, max, prop) => {
        box.replaceChildren();
        for (let v = 100; v < max; v += 100) { const s = el('span'); s.style[prop] = `${v}px`; s.textContent = v; box.append(s); }
      };
      mk(this.x, VW, 'left');
      mk(this.y, VH, 'top');
    },
  };

  /* ==========================================================================
     Build steps — each [data-b] element becomes one step with apply(t)/point()
     ========================================================================== */
  const HOME = { frame: 0, line: 0, type: 1, count: 1, scramble: 2, pen: 3, tone: 3, diffuse: 3, pop: 4, dup: 4, stamp: 4 };
  const SHAPE = { frame: 'cross', line: 'pen', type: 'text', count: 'text', scramble: 'text', pen: 'pen', tone: 'pen', diffuse: 'pen', pop: 'arrow', dup: 'grab', stamp: 'arrow' };
  const ACT = { frame: 'frame', line: 'ruling', type: 'typing', count: 'counting', scramble: 'decoding', pen: 'inking', tone: 'screentone', diffuse: 'denoising', pop: 'placing', dup: '⌥ duplicate', stamp: 'stamping' };
  const SPAN = { frame: 0.24, line: 0.1, count: 0.14, pen: 0.3, tone: 0.18, diffuse: 0.45, pop: 0.055, dup: 0.055, stamp: 0.1 };
  const DUR = { frame: 460, line: 260, count: 420, tone: 420, diffuse: 1500, pop: 190, dup: 210, stamp: 360 };
  const GLYPHS = '01#%&*+=<>/\\|ABCDEFXYZ';
  const range = document.createRange();

  let silent = false;
  const audible = () => !silent && Sound.on;

  function mkFrame(s) {
    const node = s.el;
    let committed = false;
    return {
      apply(t, prev) {
        if (t >= 1) { node.style.clipPath = ''; node.style.setProperty('--pb', '1'); }
        else if (t <= 0) { node.style.clipPath = 'inset(0 100% 100% 0)'; node.style.setProperty('--pb', '0'); }
        else {
          const r = (1 - ease.inOut(clamp(t / 0.72))) * 100;
          node.style.clipPath = `inset(0 ${r.toFixed(2)}% ${r.toFixed(2)}% 0)`;
          node.style.setProperty('--pb', clamp((t - 0.64) / 0.36).toFixed(3));
        }
        const c = t >= 0.72;
        if (c && !committed && t - prev < 0.5 && audible()) Sound.pop();
        committed = c;
      },
      point(t) {
        const r = rectOf(node);
        const e = ease.inOut(clamp(t / 0.72));
        return { a: node, x: r.width * e, y: r.height * e, e, w: r.width, h: r.height };
      },
    };
  }

  function mkType(s) {
    const node = s.el;
    const pre = !!s.pre; // read in a batch before any DOM writes (see collect)
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    const parts = [];
    let total = 0;
    for (const n of texts) {
      let str = n.nodeValue;
      if (!pre) { if (!/\S/.test(str)) continue; str = str.replace(/\s+/g, ' '); }
      if (!str) continue;
      const w = el('span', 'tw'), v = el('span', 'tw-v'), h = el('span', 'tw-h');
      h.textContent = str;
      w.append(v, h);
      n.parentNode.replaceChild(w, n);
      parts.push({ v, h, str, n: str.length, o: total, vis: 0 });
      total += str.length;
    }
    let shown = -1;
    return {
      n: total,
      apply(t) {
        const k = Math.round(total * t);
        if (k === shown) return;
        if (k > shown && shown >= 0 && k - shown < 12 && audible()) Sound.key();
        shown = k;
        for (const p of parts) {
          const vis = clamp(k - p.o, 0, p.n);
          if (vis === p.vis) continue;
          p.vis = vis;
          p.v.textContent = p.str.slice(0, vis);
          p.h.textContent = p.str.slice(vis);
        }
      },
      point() {
        const er = rectOf(node);
        if (!parts.length) return { a: node, x: 0, y: er.height / 2, h: 16, caret: true };
        let p = parts[0];
        for (const q of parts) { if (q.o < shown) p = q; else break; }
        let r = null, x = 0;
        if (p.vis > 0 && p.v.firstChild) {
          range.setStart(p.v.firstChild, p.vis - 1); range.setEnd(p.v.firstChild, p.vis);
          r = range.getBoundingClientRect(); x = r.right;
        } else if (p.h.firstChild) {
          range.setStart(p.h.firstChild, 0); range.setEnd(p.h.firstChild, Math.min(1, p.h.firstChild.length));
          r = range.getBoundingClientRect(); x = r.left;
        }
        if (!r || !r.height) return { a: node, x: er.width, y: er.height / 2, h: 16, caret: true };
        return { a: node, x: x - er.left, y: r.top + r.height / 2 - er.top, h: r.height, caret: true };
      },
    };
  }

  function mkScramble(s) {
    const node = s.el;
    const str = node.textContent.replace(/\s+/g, ' ').trim();
    node.textContent = '';
    const sr = el('span', 'sr'); sr.textContent = str;
    const wrap = el('span'); wrap.setAttribute('aria-hidden', 'true');
    const v = el('span', 'tw-v'), x = el('span', 'tw-x'), h = el('span', 'tw-h');
    h.textContent = str;
    wrap.append(v, x, h);
    node.append(sr, wrap);
    let lk = -1, lf = -1;
    return {
      n: str.length,
      apply(t) {
        const k = Math.round(str.length * t);
        const w = t > 0 && t < 1 ? Math.min(3, str.length - k) : 0;
        const f = Math.floor(performance.now() / 50);
        if (k === lk && (w === 0 || f === lf)) return;
        if (k > lk && lk >= 0 && audible()) Sound.key();
        lk = k; lf = f;
        v.textContent = str.slice(0, k);
        let sc = '';
        for (let i = 0; i < w; i++) { const ch = str[k + i]; sc += ch === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0]; }
        x.textContent = sc;
        h.textContent = str.slice(k + w);
      },
      point() {
        const er = rectOf(node);
        const tn = (x.firstChild || h.firstChild);
        let r = null;
        if (v.firstChild && v.firstChild.length) {
          range.setStart(v.firstChild, v.firstChild.length - 1); range.setEnd(v.firstChild, v.firstChild.length);
          r = range.getBoundingClientRect();
          return { a: node, x: r.right - er.left, y: r.top + r.height / 2 - er.top, h: r.height, caret: true };
        }
        if (tn && tn.length) {
          range.setStart(tn, 0); range.setEnd(tn, 1);
          r = range.getBoundingClientRect();
          return { a: node, x: r.left - er.left, y: r.top + r.height / 2 - er.top, h: r.height, caret: true };
        }
        return { a: node, x: er.width, y: er.height / 2, h: 14, caret: true };
      },
    };
  }

  function mkPen(s) {
    const svg = s.el;
    const items = [];
    const collectItems = () => {
      items.length = 0;
      for (const e of qsa('path, line, polyline, polygon, circle, ellipse, rect, text', svg)) {
        if (e.closest('defs, clipPath, mask, symbol')) continue;
        const pop = e.tagName.toLowerCase() === 'text' || e.classList.contains('fill') || e.classList.contains('fade');
        items.push({ e, pop, L: 0, o: 0, lt: -1 });
      }
    };
    collectItems();
    let total = 1;
    const m = {
      len: 0,
      measure() {
        if (svg.classList.contains('net-edges')) collectItems();
        let sum = 0, strokeSum = 0, strokes = 0;
        for (const it of items) {
          if (it.pop) continue;
          let L = 0;
          try { L = it.e.getTotalLength(); } catch (e) { L = 0; }
          if (!L) { it.pop = true; continue; }
          it.L = L; strokeSum += L; strokes++;
          it.e.style.strokeDasharray = `${L} ${L}`;
        }
        const nominal = strokes ? Math.max(10, (strokeSum / strokes) * 0.35) : 30;
        for (const it of items) {
          if (it.pop) it.L = nominal;
          it.o = sum; sum += it.L; it.lt = -1;
        }
        total = sum || 1;
        m.len = strokeSum;
        s.len = strokeSum;
      },
      apply(t) {
        const d = t * total;
        for (const it of items) {
          const lt = clamp((d - it.o) / it.L);
          if (lt === it.lt) continue;
          it.lt = lt;
          if (it.pop) it.e.style.opacity = lt >= 1 ? '' : lt.toFixed(3);
          else { it.e.style.strokeDashoffset = (it.L * (1 - lt)).toFixed(2); it.e.style.opacity = lt > 0 ? '' : '0'; }
        }
      },
      point(t) {
        if (!items.length) return null;
        const d = t * total;
        let it = items[items.length - 1];
        for (const x of items) { if (d < x.o + x.L) { it = x; break; } }
        const lt = clamp((d - it.o) / it.L);
        let p;
        try {
          if (it.pop) { const b = it.e.getBBox(); p = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
          else p = it.e.getPointAtLength(lt * it.L);
        } catch (e) { return null; }
        const ctm = it.e.getScreenCTM();
        if (!ctm) return null;
        const sr = rectOf(svg);
        return { a: svg, x: ctm.a * p.x + ctm.c * p.y + ctm.e - sr.left, y: ctm.b * p.x + ctm.d * p.y + ctm.f - sr.top };
      },
    };
    return m;
  }

  function mkTone(s) {
    const node = s.el;
    return {
      apply(t) { node.style.clipPath = t >= 1 ? '' : `inset(0 0 ${((1 - t) * 100).toFixed(2)}% 0)`; },
      point(t) {
        const r = rectOf(node);
        return { a: node, x: r.width * (0.5 + 0.42 * Math.sin(t * Math.PI * 9)), y: r.height * clamp(t) };
      },
    };
  }

  function mkDiffuse(s) {
    const node = s.el;
    return {
      apply(t) { Portrait.progress(t); },
      point(t) {
        const r = rectOf(node);
        const scan = clamp(t * 1.15);
        return { a: node, x: r.width * (0.5 + 0.42 * Math.sin(t * Math.PI * 14)), y: r.height * (0.05 + 0.9 * scan) };
      },
    };
  }

  function center(node) {
    const r = rectOf(node);
    return { a: node, x: r.width * 0.5, y: r.height * 0.55 };
  }

  function mkPop(s) {
    const node = s.el;
    let clicked = false;
    return {
      apply(t, prev) {
        if (t <= 0) { node.style.opacity = '0'; node.style.scale = '0.6'; }
        else if (t >= 1) { node.style.opacity = ''; node.style.scale = ''; }
        else { node.style.opacity = clamp(t * 3).toFixed(3); node.style.scale = (0.6 + 0.4 * ease.back(t)).toFixed(4); }
        const c = t > 0.06;
        if (c && !clicked && t - prev < 0.5) { FX.click(s); if (audible()) Sound.pop(); }
        clicked = c;
      },
      point() { return center(node); },
    };
  }

  function prevStepSibling(node) {
    let p = node.previousElementSibling;
    while (p && !(p.dataset && (p.dataset.b === 'pop' || p.dataset.b === 'dup'))) p = p.previousElementSibling;
    return p;
  }

  function mkDup(s) {
    const node = s.el;
    const src = prevStepSibling(node);
    let dx = 0, dy = 0;
    const m = {
      measure() {
        if (!src || src.offsetParent !== node.offsetParent) { dx = dy = 0; return; }
        dx = src.offsetLeft - node.offsetLeft;
        dy = src.offsetTop - node.offsetTop;
      },
      apply(t) {
        if (t <= 0) { node.style.opacity = '0'; node.style.translate = `${dx}px ${dy}px`; s.ty = dy; }
        else if (t >= 1) { node.style.opacity = ''; node.style.translate = ''; s.ty = 0; }
        else {
          const k = 1 - ease.inOut(t);
          node.style.opacity = '1';
          node.style.translate = `${(dx * k).toFixed(1)}px ${(dy * k).toFixed(1)}px`;
          s.ty = dy * k;
        }
      },
      point() { const r = rectOf(node); return { a: node, x: r.width * 0.62, y: r.height * 0.62 }; },
    };
    return m;
  }

  function mkStamp(s) {
    const node = s.el;
    const rot = parseFloat(node.dataset.rot || '0');
    let hit = false;
    return {
      apply(t, prev) {
        if (t <= 0) { node.style.opacity = '0'; node.style.scale = '1.8'; node.style.rotate = `${rot - 14}deg`; }
        else if (t >= 1) { node.style.opacity = ''; node.style.scale = ''; node.style.rotate = `${rot}deg`; }
        else {
          const e = ease.out(clamp(t / 0.5));
          node.style.opacity = clamp(t / 0.2).toFixed(3);
          node.style.scale = (1.8 - 0.8 * e).toFixed(4);
          node.style.rotate = `${(rot - 14 * (1 - e)).toFixed(2)}deg`;
        }
        const h = t >= 0.5;
        if (h && !hit && t - prev < 0.6) { FX.stamp(s); if (audible()) Sound.thump(); }
        hit = h;
      },
      point() { return center(node); },
    };
  }

  function mkCount(s) {
    const node = s.el;
    const suffix = node.dataset.suffix || '';
    let last = null;
    return {
      apply(t) {
        const target = parseFloat(node.dataset.count) || 0;
        const txt = `${Math.round(target * ease.out(clamp(t)))}${suffix}`;
        if (txt !== last) { node.textContent = txt; if (last !== null && t > 0 && t < 1 && audible()) Sound.key(); last = txt; }
        node.style.opacity = t <= 0 ? '0' : '';
      },
      point() { const r = rectOf(node); return { a: node, x: r.width + 3, y: r.height / 2, h: r.height * 0.8, caret: true }; },
    };
  }

  function mkLine(s) {
    const node = s.el;
    return {
      apply(t) { node.style.scale = t >= 1 ? '' : `${ease.inOut(clamp(t)).toFixed(4)} 1`; },
      point(t) { return { a: node, x: node.offsetWidth * ease.inOut(clamp(t)), y: node.offsetHeight / 2 }; },
    };
  }

  const FACT = { frame: mkFrame, type: mkType, scramble: mkScramble, pen: mkPen, tone: mkTone, diffuse: mkDiffuse, pop: mkPop, dup: mkDup, stamp: mkStamp, count: mkCount, line: mkLine };

  /* ---------- visual effects in the cursor layer ---------- */
  const swarm = qs('.swarm');
  const FX = {
    n: 0,
    spawn(cls, x, y, c) {
      if (!swarm || this.n > 24) return;
      const e = el('i', cls);
      e.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      e.style.setProperty('--c', c);
      swarm.append(e);
      this.n++;
      const done = () => { e.remove(); this.n--; };
      e.addEventListener('animationend', done, { once: true });
      setTimeout(() => { if (e.isConnected) done(); }, 1200);
    },
    at(s) {
      if (silent) return null;
      const a = agents[s.agent];
      if (!a || a.x < -40 || a.y < -40 || a.x > VW + 40 || a.y > VH + 40) return null;
      return a;
    },
    click(s) { const a = this.at(s); if (a) { this.spawn('fx-ripple', a.x, a.y, a.color); a.press = performance.now(); } },
    stamp(s) { const a = this.at(s); if (a) this.spawn('fx-stamp', a.x, a.y, a.color); },
  };

  /* ==========================================================================
     Agents (cursors)
     ========================================================================== */
  const AGENT_NAMES = ['supervisor', 'coder', 'researcher', 'inker', 'critic'];
  const ARROW = 'M0 0L0 17.5L4.6 13.3L7.6 20.2L10.6 18.9L7.7 12.2L13.8 12.2Z';
  const CURSOR_SVG =
    '<svg class="ag-ico" aria-hidden="true" focusable="false">' +
    `<g class="s-arrow"><path class="fillc" d="${ARROW}"/></g>` +
    '<g class="s-cross"><path class="halo" d="M0 -11V-4M0 4V11M-11 0H-4M4 0H11"/><path class="strk" d="M0 -11V-4M0 4V11M-11 0H-4M4 0H11"/><circle class="fillc" r="1.8"/></g>' +
    '<g class="s-text"><path class="halo" d="M-4 -10H4M-4 10H4M0 -10V10"/><path class="strk" d="M-4 -10H4M-4 10H4M0 -10V10"/></g>' +
    '<g class="s-pen"><path class="fillc" d="M0 0L2.4 -8.2L12.6 -18.4L18.4 -12.6L8.2 -2.4Z"/><path class="halo" style="stroke-width:1.6" d="M0.8 -0.8L6.4 -6.4"/></g>' +
    `<g class="s-grab"><path class="fillc" d="${ARROW}"/><rect class="fillc" x="13" y="15" width="11" height="11"/><path class="strk" style="stroke:var(--tx)" d="M18.5 17.5v6M15.5 20.5h6"/></g>` +
    '</svg>';

  let agents = [];
  function createAgents() {
    if (agents.length || !swarm) return;
    const spawns = [
      () => ({ x: -40, y: VH * 0.28 }),
      () => ({ x: VW * 0.3, y: VH + 40 }),
      () => ({ x: VW + 40, y: VH * 0.18 }),
      () => ({ x: VW + 40, y: VH * 0.78 }),
      () => ({ x: VW * 0.62, y: -40 }),
    ];
    agents = AGENT_NAMES.map((name, i) => {
      const c = `var(--a${i + 1})`, tx = `var(--a${i + 1}-tx)`;
      const paint = (e) => { e.style.setProperty('--c', c); e.style.setProperty('--tx', tx); return e; };
      const node = paint(el('div', 'ag'));
      node.innerHTML = `${CURSOR_SVG}<span class="ag-tag"><b></b><i></i></span>`;
      qs('.ag-tag b', node).textContent = name;
      node.dataset.shape = 'arrow';
      const caret = paint(el('i', 'ag-caret'));
      const sel = paint(el('div', 'ag-sel'));
      sel.innerHTML = '<span class="ag-dim"></span><i></i><i></i><i></i><i></i>';
      const gx = paint(el('i', 'ag-gx')), gy = paint(el('i', 'ag-gy'));
      swarm.append(gx, gy, sel, caret, node);
      const sp = spawns[i]();
      return {
        i, name, color: c, el: node, tagI: qs('.ag-tag i', node), caret, sel, dim: qs('.ag-dim', sel), gx, gy,
        spawnFn: spawns[i], x: sp.x, y: sp.y, ex: 0, ey: 0, key: null, lx: 0, ly: 0,
        shape: 'arrow', label: '', idle: null, caretOn: false, selOn: false, press: 0, steps: [], hudEl: null, hudOn: null,
      };
    });
  }

  function ptOf(step, t) {
    const loc = step.point(t);
    if (!loc) return null;
    const r = rectOf(loc.a);
    return { x: r.left + loc.x, y: r.top + loc.y, loc };
  }

  function updateAgents(dt, now) {
    let moving = false;
    for (const a of agents) {
      let act = null;
      for (const s of a.steps) if (s.t > 0 && s.t < 1) act = s;
      let P = null, key = '', shape = 'arrow', label = '', loc = null, caret = null, frame = null;
      if (act) {
        const p = ptOf(act, act.t);
        if (p) {
          loc = p.loc; key = act.id; shape = SHAPE[act.type];
          P = { x: p.x, y: p.y };
          if (loc.caret) { caret = { x: p.x, y: p.y - loc.h / 2, h: loc.h }; P.x += 9; P.y += 2; }
          if (act.type === 'frame') { frame = rectOf(act.el); label = `frame ${Math.round(frame.width)}×${Math.round(frame.height)}`; }
          else label = ACT[act.type];
        }
      }
      if (!P) {
        let prev = null, next = null;
        for (const s of a.steps) { if (s.t <= 0) { next = s; break; } prev = s; }
        const from = prev ? ptOf(prev, 1) : a.spawnFn();
        if (next && from) {
          const cur = next.dom === 'time' ? intro.clock : sm;
          const span = next.dom === 'time' ? 220 : VH * 0.12;
          const u = clamp((cur - (next.t0 - span)) / span);
          if (u > 0) {
            const to = ptOf(next, 0);
            if (to) { const e = ease.inOut(u); P = { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) }; key = `tr${next.id}`; label = '→'; }
          }
        }
        if (!P && from) { P = { x: from.x, y: from.y }; key = prev ? `pk${prev.id}` : 'spawn'; }
      }
      if (P) {
        if (key !== a.key) { a.ex = a.x - P.x; a.ey = a.y - P.y; a.key = key; }
        else if (loc && (Math.abs(loc.x - a.lx) > 48 || Math.abs(loc.y - a.ly) > 24)) { a.ex = a.x - P.x; a.ey = a.y - P.y; }
        if (loc) { a.lx = loc.x; a.ly = loc.y; }
        const k = Math.exp(-dt * 0.0105);
        a.ex *= k; a.ey *= k;
        if (Math.abs(a.ex) < 0.4) a.ex = 0;
        if (Math.abs(a.ey) < 0.4) a.ey = 0;
        if (a.ex || a.ey) moving = true;
        a.x = P.x + a.ex; a.y = P.y + a.ey;
        a.el.style.transform = `translate3d(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px, 0)`;
      }
      if (shape !== a.shape) { a.el.dataset.shape = shape; a.shape = shape; }
      if (label !== a.label) { a.tagI.textContent = label; a.label = label; }
      const idle = !act && label !== '→';
      if (idle !== a.idle) { a.el.classList.toggle('is-idle', idle); a.idle = idle; a.idleAt = now; }
      // idle collaborators step aside after a moment so they never sit on top of text
      const away = idle && now - a.idleAt > 2200;
      if (away !== a.away) { a.el.classList.toggle('is-away', away); a.away = away; }
      if (idle && !away) moving = true;
      const pressed = now - a.press < 140;
      a.el.classList.toggle('is-press', pressed);
      if (pressed) moving = true;

      if (caret) {
        if (!a.caretOn) { a.caret.classList.add('on'); a.caretOn = true; }
        a.caret.style.transform = `translate3d(${caret.x.toFixed(1)}px, ${caret.y.toFixed(1)}px, 0)`;
        a.caret.style.height = `${Math.max(8, caret.h).toFixed(1)}px`;
      } else if (a.caretOn) { a.caret.classList.remove('on'); a.caretOn = false; }

      if (frame) {
        const e = loc.e;
        const w = frame.width * e, h = frame.height * e;
        if (!a.selOn) { a.sel.classList.add('on'); a.gx.classList.add('on'); a.gy.classList.add('on'); a.selOn = true; }
        a.sel.style.transform = `translate3d(${frame.left.toFixed(1)}px, ${frame.top.toFixed(1)}px, 0)`;
        a.sel.style.width = `${w.toFixed(1)}px`;
        a.sel.style.height = `${h.toFixed(1)}px`;
        a.sel.style.opacity = String(1 - clamp((act.t - 0.72) / 0.28));
        a.dim.textContent = `${Math.round(w)} × ${Math.round(h)}`;
        const go = (0.55 * (1 - clamp((act.t - 0.6) / 0.4))).toFixed(3);
        a.gx.style.transform = `translate3d(0, ${frame.top.toFixed(1)}px, 0)`;
        a.gy.style.transform = `translate3d(${frame.left.toFixed(1)}px, 0, 0)`;
        a.gx.style.opacity = go; a.gy.style.opacity = go;
      } else if (a.selOn) {
        a.sel.classList.remove('on'); a.gx.classList.remove('on'); a.gy.classList.remove('on'); a.selOn = false;
      }
      if (act) moving = true;
    }
    return moving;
  }

  /* ==========================================================================
     Engine: collect → classify → schedule → per-frame apply
     ========================================================================== */
  let steps = [];
  const stepByEl = new Map();
  let built = false;
  let live = root.dataset.build !== 'instant';
  let sm = scrollY;
  let lastScroll = 0;
  let raf = 0;
  let lastFrame = 0;
  const intro = { active: false, done: false, clock: 0, total: 0, speed: 1, startY: 0 };
  let chapters = [];

  function collect() {
    if (built) return;
    built = true;
    let order = 0;
    const nodes = qsa('[data-b]');
    // phase 1: batch every style read before the DOM is touched (avoids ~150 forced style recalcs)
    const pre = new Map();
    for (const node of nodes) {
      if (node.dataset.b !== 'type') continue;
      const ws = getComputedStyle(node).whiteSpace;
      pre.set(node, ws.indexOf('pre') === 0 || ws === 'break-spaces');
    }
    // phase 2: build steps (DOM writes only)
    for (const node of nodes) {
      let type = node.dataset.b;
      if (type === 'dup' && !prevStepSibling(node)) type = 'pop';
      const make = FACT[type];
      if (!make) continue;
      const s = {
        el: node, type, order: order++, id: `s${order}`, t: -1, latch: 0, dom: 'scroll',
        t0: 0, t1: 1, base: 0, agent: HOME[type] || 0, home: HOME[type] || 0, forced: false,
        late: node.hasAttribute('data-b-late'), ty: 0, n: 0, len: 0, pre: pre.get(node),
      };
      s.block = type === 'frame' ? node : ((node.parentElement && node.parentElement.closest('[data-b="frame"]')) || node);
      s.inStrip = !!node.closest('.strip-track');
      const api = make(s);
      if (api.n) s.n = api.n;
      delete api.n;
      Object.assign(s, api);
      steps.push(s);
      stepByEl.set(node, s);
    }
    // phase 3: one measuring pass (layout reads) after all writes
    for (const s of steps) if (s.measure) s.measure();
    for (const s of steps) s.dep = s.block !== s.el ? stepByEl.get(s.block) || null : null;
    createAgents();
  }

  function durMs(s) {
    if (s.type === 'type') return clamp(130 + s.n * 12, 200, 1100);
    if (s.type === 'scramble') return clamp(160 + s.n * 9, 220, 620);
    if (s.type === 'pen') return clamp(500 + s.len * 0.32, 650, 1700);
    return DUR[s.type] || 300;
  }
  function spanPx(s) {
    let v;
    if (s.type === 'type') v = clamp(0.05 + s.n * 0.0011, 0.06, 0.32);
    else if (s.type === 'scramble') v = clamp(0.05 + s.n * 0.0012, 0.06, 0.13);
    else if (s.type === 'pen') v = s.late ? 0.34 : clamp(0.16 + s.len / 9000, 0.2, 0.36);
    else v = SPAN[s.type] || 0.1;
    return v * VH;
  }

  function classify() {
    rectCache.clear();
    for (const s of steps) {
      const b = rectOf(s.block);
      const gone = b.width === 0 && b.height === 0;
      if (gone || b.bottom <= 0 || (s.inStrip && strip.on && b.right <= 0)) { s.forced = true; s.dom = 'none'; continue; }
      s.forced = false;
      const vis = b.top < VH - 8 && b.left < VW;
      s.dom = vis ? 'time' : 'scroll';
    }
  }

  function baseOf(s) {
    const r = s.el.getBoundingClientRect();
    if (s.inStrip && strip.on) {
      const stage = strip.pin.getBoundingClientRect();
      const xRest = r.left - strip.x;
      const oy = r.top - stage.top - s.ty;
      if (xRest < VW * 0.86) return strip.start + oy - VH * 0.86;
      return strip.start + (xRest - VW * 0.86);
    }
    return r.top + scrollY - s.ty - VH * 0.86;
  }

  function scheduleIntro() {
    const list = steps.filter((s) => s.dom === 'time');
    const free = agents.map((a, i) => 160 + i * 70);
    const GAP = 80;
    let end = 0;
    for (const s of list) {
      const d = durMs(s);
      const dep = s.dep && s.dep.dom === 'time' ? s.dep.t0 + (s.dep.t1 - s.dep.t0) * 0.55 : 0;
      let best = 0, bestT = Infinity;
      for (let i = 0; i < agents.length; i++) {
        const t = Math.max(free[i] + GAP, dep) + (i === s.home ? 0 : 70);
        if (t < bestT) { bestT = t; best = i; }
      }
      s.agent = best;
      s.t0 = Math.max(free[best] + GAP, dep);
      s.t1 = s.t0 + d;
      free[best] = s.t1;
      end = Math.max(end, s.t1);
    }
    const CAP = 5400;
    if (end > CAP) { const k = CAP / end; for (const s of list) { s.t0 *= k; s.t1 *= k; } end = CAP; }
    intro.total = end + 260;
  }

  function scheduleScroll() {
    rectCache.clear();
    const list = steps.filter((s) => s.dom === 'scroll');
    for (const s of list) s.base = baseOf(s);
    // late steps (e.g. network edges) wait for the rest of their block
    for (const s of list) {
      if (!s.late) continue;
      let m = s.base;
      for (const x of list) if (x !== s && !x.late && x.block === s.block) m = Math.max(m, x.base);
      s.base = m + VH * 0.06;
    }
    list.sort((a, b) => a.base - b.base || a.order - b.order);
    const free = agents.map(() => -Infinity);
    const GAP = VH * 0.02;
    for (const s of list) {
      const dep = s.dep && s.dep.dom === 'scroll' ? s.dep.t0 + (s.dep.t1 - s.dep.t0) * 0.55 : -Infinity;
      let best = 0, bestT = Infinity;
      for (let i = 0; i < agents.length; i++) {
        const t = Math.max(s.base, free[i] + GAP, dep) + (i === s.home ? 0 : VH * 0.03);
        if (t < bestT) { bestT = t; best = i; }
      }
      const t0 = Math.max(s.base, free[best] + GAP, dep);
      let span = spanPx(s);
      if (t0 - s.base > VH * 0.3) span *= 0.55;
      s.agent = best; s.t0 = t0; s.t1 = t0 + Math.max(4, span);
      free[best] = s.t1;
    }
    // compress the tail so every step can finish before the end of the page
    const limit = Math.max(0, document.documentElement.scrollHeight - VH - 4);
    let A = Infinity, M = -Infinity;
    for (const s of list) if (s.t1 > limit) { A = Math.min(A, s.t0); M = Math.max(M, s.t1); }
    if (M > limit) {
      A = clamp(Math.min(A, limit - VH * 0.5), 0, limit);
      const k = M > A ? (limit - A) / (M - A) : 0;
      for (const s of list) {
        if (s.t0 > A) s.t0 = A + (s.t0 - A) * k;
        if (s.t1 > A) s.t1 = A + (s.t1 - A) * k;
        if (s.t1 - s.t0 < 4) s.t0 = s.t1 - 4;
      }
    }
  }

  function assignAgentSteps() {
    for (const a of agents) a.steps = [];
    const ordered = steps.filter((s) => !s.forced).sort((x, y) => {
      const dx = x.dom === 'time' ? 0 : 1, dy = y.dom === 'time' ? 0 : 1;
      return dx - dy || x.t0 - y.t0;
    });
    for (const s of ordered) if (agents[s.agent]) agents[s.agent].steps.push(s);
  }

  function measureChapters() {
    chapters = qsa('main > section, .fin').map((sec) => ({
      name: sec.dataset.hud || 'fin', id: sec.id, top: sec.getBoundingClientRect().top + scrollY,
    }));
  }

  function startIntro() {
    intro.active = steps.some((s) => s.dom === 'time');
    intro.done = !intro.active;
    intro.clock = 0;
    intro.speed = 1;
    intro.startY = scrollY;
    root.classList.toggle('is-intro', intro.active);
    if (hud.el) hud.el.classList.toggle('is-intro', intro.active);
  }
  function endIntro() {
    intro.active = false;
    intro.done = true;
    root.classList.remove('is-intro');
    if (hud.el) hud.el.classList.remove('is-intro');
  }

  const DEBUG = /[?&]debug/.test(location.search);
  const mark = (label, t0) => { if (DEBUG) console.log(`[dm] ${label}: ${(performance.now() - t0).toFixed(1)} ms`); };

  function boot() {
    let t0 = performance.now();
    collect();
    mark('collect', t0); t0 = performance.now();
    silent = true;
    classify();
    mark('classify', t0); t0 = performance.now();
    for (const s of steps) { const t = s.forced ? 1 : 0; s.apply(t, t); s.t = t; s.latch = 0; }
    for (const s of steps) s.el.classList.add('b-on');
    mark('apply0', t0); t0 = performance.now();
    scheduleIntro();
    scheduleScroll();
    assignAgentSteps();
    mark('schedule', t0);
    startIntro();
    silent = false;
    buildHudAgents();
    kick();
  }

  function finishAll() {
    silent = true;
    for (const s of steps) { s.forced = true; s.latch = 1; if (s.t !== 1) { s.apply(1, 1); s.t = 1; } }
    silent = false;
    endIntro();
  }

  function relayout() {
    rectCache.clear();
    layoutStrip();
    Net.layout();
    Rulers.build();
    Portrait.resize();
    if (built) {
      for (const s of steps) if (s.measure) s.measure();
      if (live) { scheduleScroll(); assignAgentSteps(); }
      silent = true;
      for (const s of steps) { const t = s.t; s.t = -1; s.apply(t < 0 ? 0 : t, t); s.t = t; }
      silent = false;
    }
    measureChapters();
    bodyH = document.body.offsetHeight;
    kick();
  }

  function advanceIdle(dt) {
    let busy = false;
    for (const a of agents) {
      for (const s of a.steps) {
        if (s.dom !== 'scroll' || s.forced || s.t >= 1) continue;
        const visible = s.t > 0 || s.base - sm < -VH * 0.06;
        if (!visible) break;
        s.latch = Math.min(1, Math.max(s.latch, s.t) + dt / (durMs(s) * 0.8));
        busy = true;
        break;
      }
    }
    return busy;
  }

  /* ---------- HUD + nav state ---------- */
  const hud = {
    el: qs('.hud'), pctEl: qs('.hud-pct'), chEl: qs('.hud-ch'), agentsEl: qs('.hud-agents'),
    last: 0, pct: -1, ch: '', done: false,
  };
  const navLinks = qsa('.nav a');
  function buildHudAgents() {
    if (!hud.agentsEl || hud.agentsEl.childElementCount) return;
    for (const a of agents) {
      const s = el('span');
      s.textContent = a.name;
      s.style.setProperty('--c', a.color);
      hud.agentsEl.append(s);
      a.hudEl = s;
    }
  }
  let navCur = '';
  function navTick() {
    const y = scrollY + VH * 0.4;
    let cur = chapters[0];
    for (const c of chapters) if (y >= c.top) cur = c;
    if (!cur) return '';
    if (cur.id !== navCur) {
      navCur = cur.id;
      for (const a of navLinks) {
        if (a.getAttribute('href') === `#${cur.id}`) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
    }
    return cur.name;
  }
  function hudTick(now) {
    if (now - hud.last < 120) return;
    hud.last = now;
    const max = Math.max(1, document.documentElement.scrollHeight - VH);
    root.style.setProperty('--prog', (scrollY / max).toFixed(4));
    const name = navTick();
    if (!hud.el || !steps.length || !live) return;
    let sum = 0;
    for (const s of steps) sum += s.t > 0 ? s.t : 0;
    const pct = Math.round((sum / steps.length) * 100);
    if (pct !== hud.pct) { hud.pctEl.textContent = `${pct}%`; hud.pct = pct; }
    if (name && name !== hud.ch) { hud.chEl.textContent = name; hud.ch = name; }
    for (const a of agents) {
      const on = !a.idle;
      if (a.hudEl && on !== a.hudOn) { a.hudEl.classList.toggle('on', on); a.hudOn = on; }
    }
    const done = pct >= 100;
    if (done !== hud.done) { hud.el.classList.toggle('is-done', done); hud.done = done; }
  }

  /* ---------- frame loop ---------- */
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  function frame(now) {
    raf = 0;
    const raw = lastFrame ? now - lastFrame : 16;
    const dt = Math.min(64, raw);
    lastFrame = now;
    const sy = scrollY;
    stripUpdate(sy);
    if (!built || !live) { hudTick(now); return; }

    const diff = sy - sm;
    if (Math.abs(diff) > VH * 1.5) sm = sy - Math.sign(diff) * VH * 0.35;
    sm += (sy - sm) * (1 - Math.exp(-dt * 0.014));
    if (Math.abs(sy - sm) < 0.5) sm = sy;

    if (intro.active) {
      // wall-clock based so slow devices get the same ~5 s intro (capped for tab switches)
      intro.clock += Math.min(250, raw) * intro.speed;
      if (intro.clock >= intro.total) endIntro();
    }
    const idle = now - lastScroll > 650 && !intro.active;

    rectCache.clear();
    for (const s of steps) {
      let t;
      if (s.forced) t = 1;
      else if (s.dom === 'time') t = intro.done ? 1 : clamp((intro.clock - s.t0) / (s.t1 - s.t0));
      else {
        const ts = clamp((sm - s.t0) / (s.t1 - s.t0));
        if (sy < s.base - VH * 0.14) s.latch = 0;
        t = Math.max(ts, s.latch);
      }
      if (t !== s.t) { const prev = s.t < 0 ? 0 : s.t; s.apply(t, prev); s.t = t; }
    }
    const busy = idle ? advanceIdle(dt) : false;

    rectCache.clear();
    const moving = updateAgents(dt, now);
    hudTick(now);

    if (intro.active || sm !== sy || busy || moving || FX.n > 0) kick();
  }

  /* ---------- live GitHub numbers (falls back silently) ---------- */
  function ago(iso) {
    const s = (Date.now() - Date.parse(iso)) / 1000;
    if (!isFinite(s)) return '';
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    const d = Math.round(s / 86400);
    return `${d} day${d === 1 ? '' : 's'} ago`;
  }
  async function ghLive() {
    const KEY = 'dm-gh-v1';
    let data = null;
    try { const c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.at < 30 * 60e3) data = c; } catch (e) { /* ignore */ }
    if (!data) {
      if (!window.fetch || !window.AbortController) return;
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 6000);
      try {
        const opt = { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } };
        const [u, r] = await Promise.all([
          fetch('https://api.github.com/users/digvijayforreal', opt),
          fetch('https://api.github.com/users/digvijayforreal/repos?sort=pushed&per_page=6', opt),
        ]);
        if (!u.ok || !r.ok) return;
        const uj = await u.json();
        const rj = await r.json();
        const latest = Array.isArray(rj) ? rj.find((x) => !x.fork && x.name !== 'portfolio') || rj[0] : null;
        data = { at: Date.now(), repos: uj.public_repos, name: latest && latest.name, pushed: latest && latest.pushed_at };
        try { sessionStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
      } catch (e) {
        return;
      } finally { clearTimeout(to); }
    }
    const stat = qs('#stat-repos');
    if (stat && Number.isFinite(data.repos) && data.repos > 0) {
      stat.dataset.count = String(data.repos);
      const st = stepByEl.get(stat);
      if (!st || st.t >= 1 || !live) stat.textContent = String(data.repos);
      else { st.t = -1; kick(); }
    }
    const box = qs('.gh-live');
    if (box && data.name && typeof data.name === 'string') {
      qs('.gh-live-t', box).textContent = `latest push: ${data.name} · ${ago(data.pushed)}`;
      box.hidden = false;
    }
  }

  /* ---------- controls ---------- */
  const btnBuild = qs('.ctl-build');
  const btnSound = qs('.ctl-sound');
  function syncBuildBtn() {
    if (!btnBuild) return;
    btnBuild.setAttribute('aria-pressed', String(live));
    qs('.ctl-l', btnBuild).textContent = live ? 'Live' : 'Static';
    btnBuild.title = live ? 'Live build on: agents draw the page as you scroll. Click for the static page.' : 'Static page. Click to replay the live build.';
  }
  function setLive(on) {
    live = on;
    store.set('dm-build', on ? 'live' : 'instant');
    syncBuildBtn();
    if (!on) {
      root.dataset.build = 'instant';
      if (built) finishAll();
      return;
    }
    delete root.dataset.build;
    if (!built) { boot(); return; }
    silent = true;
    for (const s of steps) { s.latch = 0; s.forced = false; }
    classify();
    for (const s of steps) { const t = s.forced ? 1 : 0; s.apply(t, t); s.t = t; }
    scheduleIntro();
    scheduleScroll();
    assignAgentSteps();
    for (const a of agents) { const sp = a.spawnFn(); a.x = sp.x; a.y = sp.y; a.key = null; a.ex = a.ey = 0; }
    silent = false;
    sm = scrollY;
    startIntro();
    kick();
  }

  function bindControls() {
    if (btnBuild) btnBuild.addEventListener('click', () => setLive(!live));
    if (btnSound) {
      btnSound.addEventListener('click', () => {
        if (!Sound.ensure()) return;
        Sound.on = !Sound.on;
        if (Sound.ctx.state === 'suspended') Sound.ctx.resume();
        btnSound.setAttribute('aria-pressed', String(Sound.on));
        if (Sound.on) Sound.pop();
      });
    }
    if (Theme.btn) Theme.btn.addEventListener('click', () => Theme.toggle());
    const toc = qs('#toc');
    if (toc) {
      toc.addEventListener('click', (e) => {
        if (e.target.closest('a') && toc.hidePopover) { try { toc.hidePopover(); } catch (err) { /* ignore */ } }
      });
    }
    // smooth in-page navigation (CSS smooth scrolling is off so focus scrolling stays instant)
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a || a.classList.contains('skip') || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      const target = id && document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: mqReduce.matches ? 'instant' : 'smooth', block: 'start' });
      if (history.pushState) history.pushState(null, '', `#${id}`);
    });
    const skip = qs('.hud-skip');
    if (skip) skip.addEventListener('click', () => { intro.speed = 14; kick(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && intro.active) { intro.speed = 14; kick(); } });
  }

  /* ---------- events ---------- */
  function onScroll() {
    lastScroll = performance.now();
    if (intro.active && Math.abs(scrollY - intro.startY) > 40) intro.speed = Math.max(intro.speed, 3.5);
    kick();
  }
  let rzT = 0;
  function onResize() {
    clearTimeout(rzT);
    rzT = setTimeout(() => {
      const w = innerWidth, h = innerHeight;
      if (Math.abs(w - VW) < 2 && Math.abs(h - VH) < 140) return;
      VW = w; VH = h;
      relayout();
    }, 160);
  }
  let bodyH = 0;
  let roT = 0;
  function onBodyResize() {
    clearTimeout(roT);
    roT = setTimeout(() => {
      if (Math.abs(document.body.offsetHeight - bodyH) > 2) relayout();
    }, 180);
  }
  function onFocus(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (built && live) {
      for (const s of steps) {
        if (s.forced || s.t >= 1) continue;
        if (s.el === t || s.el.contains(t) || t.contains(s.el) || s.block.contains(t)) s.latch = 1;
      }
    }
    // run after the browser's own scroll-into-view, which cannot see the horizontal strip
    if (strip.track && strip.track.contains(t)) setTimeout(() => revealInStrip(t), 0);
    kick();
  }

  /* ---------- init ---------- */
  function init() {
    const t0 = performance.now();
    Theme.sync();
    syncBuildBtn();
    bindControls();
    Net.init();
    Portrait.init();
    Rulers.build();
    layoutStrip();
    Net.layout();
    measureChapters();
    mark('layout', t0);

    if (location.hash) {
      const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
    sm = scrollY;

    if (live) boot();
    else { for (const n of qsa('[data-b]')) n.classList.add('b-on'); Portrait.progress(1); }

    bodyH = document.body.offsetHeight;
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onResize);
    document.addEventListener('focusin', onFocus);
    if ('ResizeObserver' in window) new ResizeObserver(onBodyResize).observe(document.body);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => relayout());
    mqStrip.addEventListener && mqStrip.addEventListener('change', () => relayout());

    const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
    later(() => ghLive(), { timeout: 3000 });
    if (/[?&]debug/.test(location.search)) {
      window.__dm = { strip, intro, get steps() { return steps; }, get agents() { return agents; }, get sm() { return sm; }, relayout };
    }
    kick();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
