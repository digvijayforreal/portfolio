/* =========================================================
   Digvijay Mali · portfolio engine (vanilla, no dependencies)
   - Multi-cursor "live writing": text types & panels draw per frame,
     scrubbed by scroll (reversible), hero is time-driven on load.
   - Pinned horizontal projects track
   - Neural-net canvas with forward-pass signals
   - View-transition theme wipe, scramble nav, magnetic buttons, tilt cards
   ========================================================= */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = document.documentElement;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const wideQuery = matchMedia('(min-width: 900px) and (min-height: 600px)');

  try {
    initTheme();
    initMenu();
    initScramble();
    if (fine && !reduce) initPointerFx();
    initNN();
    initEngine();
  } catch (err) {
    // Never leave content hidden if something fails
    root.classList.remove('js');
    console.error(err);
  }

  /* ---------------- Theme ---------------- */
  function initTheme() {
    const btn = $('#themeToggle');
    const label = $('.tt-label', btn);
    const meta = $('meta[name="theme-color"]');
    const apply = (t) => {
      root.dataset.theme = t;
      try { localStorage.setItem('dm-theme', t); } catch (e) { /* private mode */ }
      btn.setAttribute('aria-pressed', String(t === 'pop'));
      btn.setAttribute('aria-label', t === 'pop' ? 'Switch to dark ink mode' : 'Switch to colorful pop mode');
      label.textContent = t === 'pop' ? 'Pop' : 'Ink';
      meta.setAttribute('content', t === 'pop' ? '#fff3d1' : '#0b0b0f');
      window.dispatchEvent(new Event('themechange'));
    };
    apply(root.dataset.theme || 'ink');

    btn.addEventListener('click', () => {
      const next = root.dataset.theme === 'ink' ? 'pop' : 'ink';
      if (!document.startViewTransition || reduce) return apply(next);
      const r = btn.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      const vt = document.startViewTransition(() => apply(next));
      vt.ready.then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] },
          { duration: 700, easing: 'cubic-bezier(.7,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
        );
      }).catch(() => {});
    });
  }

  /* ---------------- Mobile menu ---------------- */
  function initMenu() {
    const head = $('#siteHead'), btn = $('#menuBtn');
    const set = (open) => {
      head.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    btn.addEventListener('click', () => set(!head.classList.contains('open')));
    $$('.nav a').forEach((a) => a.addEventListener('click', () => set(false)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
    document.addEventListener('click', (e) => { if (!head.contains(e.target)) set(false); });

    // Active link highlight
    const links = new Map($$('.nav a').map((a) => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          links.forEach((a) => a.classList.remove('active'));
          const a = links.get(en.target.id);
          if (a) a.classList.add('active');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
  }

  /* ---------------- Scramble text on nav hover ---------------- */
  function initScramble() {
    if (reduce) return;
    const glyphs = 'アカサタナハマヤラワ01ΣλΔ∇#';
    $$('.nav a, .logo').forEach((el) => {
      const final = el.textContent;
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', final);
      let timer = 0;
      const run = () => {
        clearInterval(timer);
        let f = 0;
        timer = setInterval(() => {
          el.textContent = [...final].map((ch, i) =>
            ch === ' ' || i < f / 2 ? ch : glyphs[(Math.random() * glyphs.length) | 0]).join('');
          if (++f / 2 > final.length) { clearInterval(timer); el.textContent = final; }
        }, 28);
      };
      if (el.classList.contains('logo')) {
        // keep the logo's accent span intact
        const html = el.innerHTML;
        el.addEventListener('mouseenter', () => {
          clearInterval(timer);
          let f = 0;
          timer = setInterval(() => {
            el.textContent = [...'DM/'].map((ch, i) => (i < f / 2 ? ch : glyphs[(Math.random() * glyphs.length) | 0])).join('');
            if (++f / 2 > 3) { clearInterval(timer); el.innerHTML = html; }
          }, 40);
        });
        return;
      }
      el.addEventListener('mouseenter', run);
      el.addEventListener('focus', run);
    });
  }

  /* ---------------- Magnetic buttons + tilt/spotlight cards ---------------- */
  function initPointerFx() {
    $$('.magnetic').forEach((b) => {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
        b.style.transform = `translate(${x * 0.22}px, ${y * 0.35}px)`;
      });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
    $$('.card').forEach((c) => {
      c.addEventListener('pointermove', (e) => {
        const r = c.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        c.style.setProperty('--mx', `${px * 100}%`);
        c.style.setProperty('--my', `${py * 100}%`);
        c.style.setProperty('--ry', `${(px - 0.5) * 8}deg`);
        c.style.setProperty('--rx', `${(0.5 - py) * 8}deg`);
      });
      c.addEventListener('pointerleave', () => {
        c.style.setProperty('--rx', '0deg');
        c.style.setProperty('--ry', '0deg');
      });
    });
  }

  /* ---------------- Neural-network canvas ---------------- */
  function initNN() {
    const c = $('#nn');
    if (!c) return;
    const ctx = c.getContext('2d');
    let w = 0, h = 0, nodes = [], layers = [], pulses = [], colors = {}, visible = true, raf = 0, last = 0, spawnT = 0;
    const mouse = { x: -1e4, y: -1e4 };

    const readColors = () => {
      const cs = getComputedStyle(root);
      colors = {
        line: cs.getPropertyValue('--line').trim(),
        a1: cs.getPropertyValue('--accent').trim(),
        a2: cs.getPropertyValue('--accent-2').trim(),
        a3: cs.getPropertyValue('--accent-3').trim(),
      };
    };

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = c.clientWidth; h = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const shape = w < 700 ? [3, 5, 5, 2] : [4, 7, 9, 7, 3];
      nodes = []; layers = [];
      shape.forEach((n, li) => {
        const x = w * (0.1 + 0.8 * (li / (shape.length - 1)));
        const L = [];
        for (let i = 0; i < n; i++) {
          const y = h * (0.18 + 0.64 * (n === 1 ? 0.5 : i / (n - 1)));
          const node = { x, y, ox: x, oy: y, ph: Math.random() * 6.28, li, glow: 0 };
          nodes.push(node); L.push(node);
        }
        layers.push(L);
      });
      readColors();
      if (reduce) draw(0);
    };

    const spawn = (from) => {
      const li = from ? from.li : 0;
      if (li >= layers.length - 1) return;
      const a = from || layers[0][(Math.random() * layers[0].length) | 0];
      const next = layers[li + 1];
      const b = next[(Math.random() * next.length) | 0];
      pulses.push({ a, b, t: 0, s: 0.9 + Math.random() * 0.9, col: [colors.a1, colors.a2, colors.a3][(Math.random() * 3) | 0] });
    };

    const draw = (t) => {
      ctx.clearRect(0, 0, w, h);
      const time = t / 1000;
      for (const n of nodes) {
        n.x = n.ox + Math.sin(time * 0.7 + n.ph) * 3;
        n.y = n.oy + Math.cos(time * 0.9 + n.ph) * 5;
        const d = Math.hypot(n.x - mouse.x, n.y - mouse.y);
        n.glow = Math.max(n.glow * 0.94, d < 140 ? 1 - d / 140 : 0);
      }
      // edges
      ctx.lineWidth = 1;
      for (let li = 0; li < layers.length - 1; li++) {
        for (const a of layers[li]) for (const b of layers[li + 1]) {
          ctx.globalAlpha = 0.1 + Math.max(a.glow, b.glow) * 0.4;
          ctx.strokeStyle = colors.line;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      // pulses (forward pass)
      for (const p of pulses) {
        const x = p.a.x + (p.b.x - p.a.x) * p.t, y = p.a.y + (p.b.y - p.a.y) * p.t;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = p.col;
        ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 6.283); ctx.fill();
        ctx.globalAlpha = 0.25;
        ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.283); ctx.fill();
      }
      // nodes
      for (const n of nodes) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = n.glow > 0.05 ? colors.a1 : colors.line;
        ctx.beginPath(); ctx.arc(n.x, n.y, 4 + n.glow * 5, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const tick = (t) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
      spawnT -= dt;
      if (spawnT <= 0 && pulses.length < 40) { spawn(null); spawnT = 0.18; }
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += dt * p.s;
        if (p.t >= 1) { p.b.glow = 1; pulses.splice(i, 1); if (Math.random() < 0.85) spawn(p.b); }
      }
      draw(t);
      raf = requestAnimationFrame(tick);
    };
    const start = () => { if (!raf && !reduce) { last = 0; raf = requestAnimationFrame(tick); } };

    build();
    let rt = 0;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(build, 150); });
    window.addEventListener('themechange', () => { readColors(); if (reduce) draw(0); });
    c.parentElement.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    });
    c.parentElement.addEventListener('pointerleave', () => { mouse.x = mouse.y = -1e4; });
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) start(); }).observe(c);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
    start();
  }

  /* ---------------- Live-writing engine ---------------- */
  function initEngine() {
    const items = [];
    const near = new Set();
    let order = 0;

    // Build items in document order
    $$('[data-w], [data-draw], [data-path]').forEach((el) => {
      const it = { el, order: order++, p: -1, hero: el.hasAttribute('data-hero'), hx: !!el.closest('.h-track'), near: false };
      if (el.hasAttribute('data-w')) {
        const text = el.textContent.replace(/\s+/g, ' ').trim();
        el.textContent = '';
        const ghost = document.createElement('span'); ghost.className = 'w-ghost'; ghost.textContent = text;
        const live = document.createElement('span'); live.className = 'w-live'; live.setAttribute('aria-hidden', 'true');
        const t = document.createElement('span'); t.className = 'w-t';
        const caret = document.createElement('span'); caret.className = 'w-caret';
        live.append(t, caret);
        el.append(ghost, live);
        el.classList.add('w');
        Object.assign(it, { kind: 'w', text, t, caret, shown: -1 });
      } else if (el.hasAttribute('data-path')) {
        const len = el.getTotalLength();
        el.style.strokeDasharray = `${len}`;
        Object.assign(it, { kind: 'path', len });
      } else {
        Object.assign(it, { kind: 'd' });
      }
      items.push(it);
    });

    const apply = (it, p) => {
      if (p === it.p) return;
      const was = it.p;
      it.p = p;
      if (it.kind === 'w') {
        const n = Math.round(p * it.text.length);
        if (n !== it.shown) { it.shown = n; it.t.textContent = it.text.slice(0, n); }
        it.el.classList.toggle('typing', p > 0 && p < 1);
      } else if (it.kind === 'd') {
        it.el.style.setProperty('--p', p.toFixed(4));
        it.el.classList.toggle('done', p >= 1);
      } else {
        it.el.style.strokeDashoffset = `${it.len * (1 - p)}`;
      }
      it.justDone = was < 1 && was >= 0 && p >= 1;
    };

    /* ----- Pinned horizontal projects ----- */
    const hPin = $('.h-pin'), track = $('.h-track');
    let hDist = 0;
    function layoutH() {
      if (wideQuery.matches) {
        hPin.style.height = '';
        hDist = Math.max(0, track.scrollWidth - innerWidth);
        hPin.style.height = `${hDist + innerHeight}px`;
      } else {
        hDist = 0; hPin.style.height = ''; track.style.transform = '';
      }
    }
    function updateH() {
      if (!hDist) return;
      const r = hPin.getBoundingClientRect();
      const p = clamp(-r.top / (r.height - innerHeight));
      track.style.transform = `translate3d(${(-p * hDist).toFixed(1)}px,0,0)`;
    }
    layoutH();
    if (document.fonts) document.fonts.ready.then(() => { layoutH(); updateH(); dirty = true; });

    /* ----- HUD + progress ----- */
    const bar = $('.progress span');
    const hudE = $('#hudEpoch'), hudL = $('#hudLoss'), hudA = $('#hudAcc');
    let lastEpoch = -1;
    function updateHud() {
      const max = root.scrollHeight - innerHeight;
      const p = max > 0 ? clamp(scrollY / max) : 0;
      bar.style.transform = `scaleX(${p.toFixed(4)})`;
      const epoch = Math.round(p * 100);
      if (epoch !== lastEpoch) {
        lastEpoch = epoch;
        hudE.textContent = String(epoch).padStart(3, '0');
        hudL.textContent = (2.302 * Math.exp(-4.2 * p) + 0.021).toFixed(3);
        hudA.textContent = (99.4 * (1 - Math.exp(-4.5 * p))).toFixed(1).padStart(4, '0');
      }
    }

    let dirty = true;
    let rz = 0;
    addEventListener('resize', () => {
      clearTimeout(rz);
      rz = setTimeout(() => { layoutH(); updateH(); dirty = true; }, 120);
    });
    wideQuery.addEventListener('change', () => { layoutH(); updateH(); dirty = true; });

    // Reduced motion: everything fully written, no cursors; pin stays scroll-linked.
    if (reduce) {
      items.forEach((it) => apply(it, 1));
      let ticking = false;
      addEventListener('scroll', () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => { ticking = false; updateH(); updateHud(); });
      }, { passive: true });
      updateH(); updateHud();
      return;
    }
    items.forEach((it) => apply(it, 0));

    /* ----- Hero timeline (time-driven on page open) ----- */
    const heroItems = items.filter((it) => it.hero);
    let acc = 250;
    heroItems.forEach((it) => {
      const dur = it.kind === 'w' ? Math.max(320, it.text.length * 32) : 650;
      it.start = acc; it.dur = dur;
      acc += dur * 0.4; // overlap so several cursors work at once
    });
    const heroEnd = Math.max(...heroItems.map((it) => it.start + it.dur));
    let heroDone = heroItems.length === 0;
    let t0 = 0;

    /* ----- Cursors ----- */
    const cursorDefs = [
      { name: 'triage.agent', cls: 'c1' },
      { name: 'rag.agent', cls: 'c2' },
      { name: 'ppo.agent', cls: 'c3' },
      { name: 'digvijay', cls: 'c4' },
    ];
    const layer = $('#cursors');
    const svg = '<svg viewBox="0 0 24 24"><path d="M3 2 L3 20 L8 15.5 L11.5 22.5 L14.5 21 L11 14 L18 14 Z"/></svg>';
    const cursors = cursorDefs.map((d, i) => {
      const el = document.createElement('div');
      el.className = `mc ${d.cls}`;
      el.innerHTML = `${svg}<span class="tag"></span>`;
      el.querySelector('.tag').textContent = d.name;
      layer.appendChild(el);
      const x = innerWidth * (0.2 + 0.2 * i), y = innerHeight + 40;
      return { el, x, y, tx: x, ty: y, item: null, idleAt: 0, on: false };
    });

    const setOn = (c, on) => { if (c.on !== on) { c.on = on; c.el.classList.toggle('on', on); } };
    const click = (c) => {
      c.el.classList.remove('click');
      void c.el.offsetWidth; // restart animation
      c.el.classList.add('click');
    };

    /* ----- Proximity tracking (only process items near viewport) ----- */
    const byEl = new Map(items.map((it) => [it.el, it]));
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const it = byEl.get(en.target);
        if (!it || it.hero) continue; // hero is time-driven, then stays written
        if (en.isIntersecting) { near.add(it); it.near = true; }
        else {
          near.delete(it); it.near = false;
          apply(it, settle(it)); // settle final state
        }
      }
      dirty = true;
    }, { rootMargin: '40% 40% 40% 40%' });
    items.forEach((it) => io.observe(it.el));

    function progressFor(it, vw, vh) {
      const r = it.el.getBoundingClientRect();
      let start, span;
      if (it.kind === 'd') { start = 0.98; span = 0.26; }
      else if (it.kind === 'path') { start = 0.9; span = 0.55; }
      else { start = 0.9; span = 0.4; }
      let p = (vh * start - r.top) / (vh * span);
      if (it.hx && hDist > 0) p = Math.min(p, (vw * start - r.left) / (vw * span));
      return clamp(p);
    }

    // Final state for an item leaving the viewport. Uses its position, not the
    // scroll formula, so fast scrolls (or a stale pin transform) can't strand
    // half-written text above the fold.
    function settle(it) {
      const r = it.el.getBoundingClientRect();
      if (r.bottom < 0 || r.right < 0) return 1;
      if (r.top > innerHeight || r.left > innerWidth) return 0;
      return progressFor(it, innerWidth, innerHeight);
    }

    function caretPoint(it) {
      if (it.kind === 'w') {
        const r = it.caret.getBoundingClientRect();
        return [r.left + 1, r.top + r.height * 0.55];
      }
      if (it.kind === 'd') {
        const r = it.el.getBoundingClientRect();
        return [r.left + r.width * it.p, r.top + r.height * it.p];
      }
      const pt = it.el.getPointAtLength(it.len * it.p);
      const m = it.el.getScreenCTM();
      return [m.a * pt.x + m.c * pt.y + m.e, m.b * pt.x + m.d * pt.y + m.f];
    }

    /* ----- Marquee velocity skew ----- */
    const marquee = $('.marquee');
    let lastY = scrollY, skew = 0, frameId = 0;

    /* ----- Main loop ----- */
    addEventListener('scroll', () => { dirty = true; }, { passive: true });

    function frame(now) {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      if (!t0) t0 = now;

      const heroRunning = !heroDone;
      const moving = cursors.some((c) => c.on || Math.abs(c.tx - c.x) > 0.5 || Math.abs(c.ty - c.y) > 0.5);
      const skewing = Math.abs(skew) > 0.02;
      if (!dirty && !heroRunning && !moving && !skewing) return;
      const wasDirty = dirty;
      dirty = false;

      const vw = innerWidth, vh = innerHeight;

      // writes that affect layout first (track transform)
      updateH();

      // READ phase
      const work = [];
      if (heroRunning) {
        const el = now - t0;
        for (const it of heroItems) { it.np = clamp((el - it.start) / it.dur); work.push(it); }
        if (el > heroEnd + 50) {
          heroDone = true;
          heroItems.forEach((it) => { it.np = 1; });
        }
      }
      if (wasDirty || heroRunning) {
        for (const it of near) {
          if (it.hero) continue;
          it.np = progressFor(it, vw, vh);
          work.push(it);
        }
      }

      // WRITE phase
      for (const it of work) apply(it, it.np);

      // Cursor assignment: active = currently writing items, in document order
      const active = [];
      for (const it of work) if (it.p > 0 && it.p < 1) active.push(it);
      active.sort((a, b) => a.order - b.order);
      const fid = ++frameId;
      for (const it of work) it.seen = fid;
      const taken = new Set();
      for (const c of cursors) {
        if (!c.item) continue;
        if (c.item.justDone) { click(c); c.item.justDone = false; }
        // release only if this item was re-evaluated this frame and is no longer being written
        const gone = !c.item.hero && !c.item.near;
        if (gone || (c.item.seen === fid && !(c.item.p > 0 && c.item.p < 1))) { c.item = null; c.idleAt = now; }
        else taken.add(c.item);
      }
      let ai = 0;
      for (const c of cursors) {
        if (c.item) continue;
        while (ai < active.length && taken.has(active[ai])) ai++;
        if (ai < active.length) { c.item = active[ai]; taken.add(active[ai]); ai++; }
      }

      // Cursor targets (READ) then positions (WRITE)
      for (const c of cursors) {
        if (c.item) {
          const [x, y] = caretPoint(c.item);
          c.tx = x; c.ty = y;
          setOn(c, true);
        } else if (c.on && now - c.idleAt > 900) {
          setOn(c, false);
        }
      }
      for (const c of cursors) {
        // Lerp toward target: gives each agent a smooth, human-like glide
        const k = c.item ? 0.28 : 0.12;
        c.x += (c.tx - c.x) * k;
        c.y += (c.ty - c.y) * k;
        if (!c.on && Math.abs(c.tx - c.x) < 0.6) { c.x = c.tx; c.y = c.ty; }
        c.el.style.transform = `translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,0)`;
      }

      // Marquee velocity skew
      const dy = scrollY - lastY; lastY = scrollY;
      skew += (clamp(dy * 0.15, -8, 8) - skew) * 0.15;
      if (Math.abs(skew) <= 0.02) skew = 0;
      if (marquee) marquee.style.setProperty('--skew', `${skew.toFixed(2)}deg`);

      if (wasDirty) updateHud();
    }
    updateHud();
    requestAnimationFrame(frame);

    // Once hero finishes, hand its items to the scroll observer (they stay written)
    const handoff = setInterval(() => {
      if (!heroDone) return;
      clearInterval(handoff);
      heroItems.forEach((it) => { apply(it, 1); });
    }, 200);
  }
})();
