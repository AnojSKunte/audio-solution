// Audio Solution site: sound drawn as light.
// One renderer draws "strands" (an app's sound) as ribbons of light from a source to an output, with specks
// of light flowing along them. While strands share a speaker they braid; as the visitor scrolls the pinned
// section they come apart one app at a time, and at the end the visitor routes them by hand.
//
// Smoothness rules kept here: nothing reads the page layout inside an animation frame (positions are measured
// on resize and on ScrollTrigger refresh only); canvases sleep when off screen; pixel density is capped; levels
// and chapters only write to the page when their value really changes.
(() => {
  'use strict';
  const root = document.documentElement;
  const motion = root.classList.contains('motion-ok');
  const css = getComputedStyle(root);
  const INK = css.getPropertyValue('--strand').trim() || css.getPropertyValue('--color-ink').trim() || 'oklch(93.5% 0.012 85)';
  const ACCENT = css.getPropertyValue('--strand-lit').trim() || css.getPropertyValue('--color-accent').trim() || 'oklch(82% 0.095 68)';
  const LINE_A = parseFloat(css.getPropertyValue('--strand-a')) || 0.17;      // how bright an ordinary strand is
  const LIT_A = parseFloat(css.getPropertyValue('--strand-lit-a')) || 0.5;    // and the strand that matters
  const BLEND = css.getPropertyValue('--strand-blend').trim() || 'lighter';   // light adds up on the night; on colour it is painted
  const HERO_LIT_TOP = css.getPropertyValue('--hero-lit').trim() === 'top';   // which hero strand is the lit one (it must not cross the head)
  const DPR = Math.min(window.devicePixelRatio || 1, (navigator.deviceMemory || 8) <= 8 ? 1.5 : 2);

  // ---- small maths ----
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpPt = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
  const window01 = (p, from, to) => ease(clamp((p - from) / (to - from)));
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  function cubicInto(out, p0, p1, p2, p3, t) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.x = a * p0.x + b * p1.x + c * p2.x + d * p3.x;
    out.y = a * p0.y + b * p1.y + c * p2.y + d * p3.y;
  }
  const N = 96; // points along a strand
  function samplePath(S, M, E, pts) {
    const d1 = Math.max(40, M.x - S.x), d2 = Math.max(40, E.x - M.x);
    const a1 = { x: S.x + d1 * 0.55, y: S.y }, a2 = { x: M.x - d1 * 0.55, y: M.y };
    const b1 = { x: M.x + d2 * 0.5, y: M.y }, b2 = { x: E.x - d2 * 0.5, y: E.y };
    const half = N / 2;
    for (let i = 0; i <= half; i++) cubicInto(pts[i], S, a1, a2, M, i / half);
    for (let i = 1; i <= half; i++) cubicInto(pts[half + i], M, b1, b2, E, i / half);
    return pts;
  }
  const newPts = () => Array.from({ length: N + 1 }, () => ({ x: 0, y: 0 }));

  // ---- the light renderer ----
  class Light {
    constructor(canvas, scene, opts = {}) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d', { alpha: true });
      this.scene = scene;
      this.pointer = opts.pointer ? { x: -9999, y: -9999, sx: -9999, sy: -9999, on: 0, son: 0 } : null;
      this.buf = [];
      this.time = 0;
      this.visible = false;
      this.resize();
      new ResizeObserver(() => this.resize()).observe(canvas);
      new IntersectionObserver((es) => {
        this.visible = es[0].isIntersecting;
        if (this.visible && motion) this.loop();
      }, { rootMargin: '80px' }).observe(canvas);
      if (this.pointer && motion) {
        const host = opts.pointer;
        host.addEventListener('pointermove', (e) => {
          if (e.pointerType === 'touch') return;
          // the canvas's place was measured on resize; correct it by how far the page has scrolled since
          this.pointer.x = e.clientX - this.rect.left;
          this.pointer.y = e.clientY - this.rect.top + (window.scrollY - this.rectScroll);
          this.pointer.on = 1;
        }, { passive: true });
        host.addEventListener('pointerleave', () => { this.pointer.on = 0; }, { passive: true });
      }
      if (!motion) requestAnimationFrame(() => this.draw(12));
    }
    resize() {
      const r = this.canvas.getBoundingClientRect();
      this.rect = r; this.rectScroll = window.scrollY;
      this.w = r.width; this.h = r.height;
      this.canvas.width = Math.max(1, Math.round(r.width * DPR));
      this.canvas.height = Math.max(1, Math.round(r.height * DPR));
      this.g.setTransform(DPR, 0, 0, DPR, 0, 0);
      if (this.onResize) this.onResize();
      if (!motion || !this.visible) this.draw(this.time || 12);
    }
    loop() {
      if (this.running) return;
      this.running = true;
      let last = 0;
      const tick = (now) => {
        if (!this.visible || document.hidden) { this.running = false; return; }
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        this.time += dt;
        if (this.pointer) {
          const p = this.pointer;
          p.son += (p.on - p.son) * 0.08;
          p.sx = p.sx < -999 ? p.x : p.sx + (p.x - p.sx) * 0.14;
          p.sy = p.sy < -999 ? p.y : p.sy + (p.y - p.sy) * 0.14;
        }
        this.draw(this.time);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    draw(time) {
      const { g, w, h } = this;
      g.clearRect(0, 0, w, h);
      if (w < 2 || h < 2) return;
      const strands = this.scene(w, h, time);
      g.globalCompositeOperation = BLEND;
      strands.forEach((s, i) => this.strand(s, time, i));
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    // One strand: a ribbon of fine lines that twist, braided with its neighbours while bundled, drawn up to
    // `reach` of its length, with specks of light (a soft halo and a bright core) travelling along it.
    strand(s, time, index) {
      const g = this.g;
      const reach = s.reach == null ? 1 : s.reach;
      if (reach <= 0.002) return;
      const pts = samplePath(s.S, s.M, s.E, this.buf[index] || (this.buf[index] = newPts()));
      const last = Math.max(1, Math.floor(N * reach));
      const lines = s.lines || 3;
      const alpha = s.alpha == null ? 1 : s.alpha;
      const ptr = this.pointer && this.pointer.son > 0.01 ? this.pointer : null;
      const R = 150;
      g.strokeStyle = s.lit ? ACCENT : INK;
      g.lineWidth = s.lit ? 1.3 : 1;
      for (let k = 0; k < lines; k++) {
        g.beginPath();
        for (let i = 0; i <= last; i++) {
          const p = pts[i], q = pts[i < N ? i + 1 : N], o = pts[i > 0 ? i - 1 : 0];
          let nx = o.y - q.y, ny = q.x - o.x;
          const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
          const u = i / N;
          const bell = Math.exp(-((u - 0.5) * (u - 0.5)) / 0.05);
          let off = s.bundle * 9 * bell * Math.sin(u * 22 - time * 1.1 + s.phase)
                  + (k - (lines - 1) / 2) * 1.7 * Math.cos(u * 9 - time * 0.9 + s.phase * 1.7 + k * 0.4);
          if (ptr) {
            // the pointer parts the strands it comes near: each pushed to its own side, softly
            const dx = p.x - ptr.sx, dy = p.y - ptr.sy, d = Math.hypot(dx, dy);
            if (d < R) { const f = 1 - d / R; off += (s.side || 1) * 46 * f * f * ptr.son; }
          }
          const x = p.x + nx * off, y = p.y + ny * off;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.globalAlpha = (s.lit ? LIT_A : LINE_A) * alpha;
        g.stroke();
      }
      const n = s.specks || 7;
      g.fillStyle = s.lit ? ACCENT : INK;
      for (let j = 0; j < n; j++) {
        const u = ((time * (s.speed || 0.09) + j / n + s.phase * 0.13) % 1 + 1) % 1;
        if (u > reach) continue;
        const p = pts[Math.round(u * N)];
        const fade = Math.sin(Math.PI * clamp(u / Math.max(0.05, reach))) * alpha;
        g.globalAlpha = (s.lit ? 0.16 : 0.08) * fade;
        g.beginPath(); g.arc(p.x, p.y, s.lit ? 5 : 3.5, 0, 6.2832); g.fill();
        g.globalAlpha = (s.lit ? 0.95 : 0.6) * fade;
        g.beginPath(); g.arc(p.x, p.y, s.lit ? 1.8 : 1.3, 0, 6.2832); g.fill();
      }
    }
  }

  // ---- hero: six sounds wound into one cable, heading for one speaker; scrolling away loosens it ----
  const hero = { out: 0 };
  const heroCanvas = document.querySelector('.hero__light');
  if (heroCanvas) {
    new Light(heroCanvas, (w, h) => {
      const narrow = w < 720;
      const ys = narrow ? [0.1, 0.17, 0.24, 0.31, 0.38, 0.45] : [0.2, 0.36, 0.52, 0.7, 0.86, 0.97];
      const M = narrow ? { x: w * 0.68, y: h * 0.26 } : { x: w * (0.74 + hero.out * 0.08), y: h * 0.5 };
      const E = narrow ? { x: w + 60, y: h * 0.22 } : { x: w + 60, y: h * 0.44 };
      return ys.map((y, i) => ({
        S: { x: -60, y: h * y }, M, E, bundle: 1.25 * (1 - hero.out * 0.6), phase: i * (Math.PI / 3), lines: 3,
        lit: i === (HERO_LIT_TOP && !narrow ? 0 : ys.length - 1), speed: 0.055 + i * 0.007, specks: 9, alpha: 0.95,
        side: i < ys.length / 2 ? -1 : 1
      }));
    }, { pointer: document.querySelector('.hero') });
  }

  // ---- the split: the pinned story, then the visitor's turn ----
  const stage = document.querySelector('.split__stage');
  const state = { p: motion ? 0 : 1 };
  const LIVE_FROM = 0.9; // the visitor's turn starts once the story's last picture is complete
  if (stage) {
    const canvas = stage.querySelector('.split__light');
    const ids = { sources: ['music', 'call', 'game', 'browser', 'tab'], outputs: ['room', 'phones', 'kitchen'] };
    const el = (id) => stage.querySelector(`[data-id="${id}"]`);
    const geo = { src: {}, out: {}, plates: {} };
    const measure = () => {
      const s = stage.getBoundingClientRect();
      for (const id of ids.sources) {
        const r = el(id).getBoundingClientRect();
        const t = el(id).style.transform; // a chip being dragged is measured at home
        const dx = id in drag ? drag[id].x : 0, dy = id in drag ? drag[id].y : 0;
        geo.src[id] = { x: r.right - s.left - (t ? dx : 0), y: r.top + r.height / 2 - s.top - (t ? dy : 0) };
      }
      for (const id of ids.outputs) {
        const r = el(id).getBoundingClientRect();
        geo.out[id] = { x: r.left - s.left, y: r.top + r.height / 2 - s.top };
        geo.plates[id] = { left: r.left - s.left, top: r.top - s.top, right: r.right - s.left, bottom: r.bottom - s.top };
      }
    };

    // where each app plays once the story is told; the visitor can change these at the end
    const routes = { music: 'room', call: 'phones', game: 'room', browser: 'room', tab: 'phones' };
    const ends = {};      // the point each strand's end is easing toward, per app
    const drag = {};      // live offset of a chip being dragged, per app
    const bars = {}, shown = {};
    ids.outputs.forEach((id) => { bars[id] = el(id).querySelector('.plate__slot i'); shown[id] = -1; });
    const shimmer = (t, seed) => 0.06 * Math.sin(t * 3.1 + seed) + 0.04 * Math.sin(t * 7.3 + seed * 2);

    const light = new Light(canvas, (w, h, time) => {
      if (!geo.out.room) return [];
      const p = state.p;
      const call = window01(p, 0.12, 0.26);
      const copy = window01(p, 0.36, 0.5);
      const tab = window01(p, 0.58, 0.72);
      const loosen = window01(p, 0.76, 0.88);
      const live = p >= LIVE_FROM;
      const bundled = 1 - loosen;
      const M = { x: w * 0.52, y: geo.out.room.y };
      const focus = p < 0.31 ? 'call' : p < 0.54 ? 'copy' : p < 0.76 ? 'tab' : null;
      const S = (id) => drag[id] ? { x: geo.src[id].x + drag[id].x, y: geo.src[id].y + drag[id].y } : geo.src[id];
      // a strand's end eases to its output (and follows the visitor's choice at the end)
      const endFor = (id, storyEnd) => {
        const target = live ? geo.out[routes[id]] : storyEnd;
        const e = ends[id] || (ends[id] = { x: target.x, y: target.y });
        const k = live ? 0.12 : 0.25; // always glide, never jump
        e.x += (target.x - e.x) * k; e.y += (target.y - e.y) * k;
        return e;
      };
      const strands = [];
      [['music', 0], ['game', 2.1], ['browser', 4.2]].forEach(([id, phase]) => {
        const E = endFor(id, geo.out.room);
        strands.push({ S: S(id), M: lerpPt(mid(S(id), E), M, bundled), E, bundle: bundled, phase, lit: id in drag });
      });
      const callE = endFor('call', lerpPt(geo.out.room, geo.out.phones, call));
      strands.push({ S: S('call'), M: lerpPt(lerpPt(M, mid(S('call'), callE), call), mid(S('call'), callE), loosen), E: callE,
        bundle: (1 - call) * bundled, phase: 1.05, lit: focus === 'call' || 'call' in drag });
      if (copy > 0) strands.push({ S: S('music'), M: mid(S('music'), geo.out.kitchen), E: geo.out.kitchen, bundle: 0, phase: 3.3, reach: copy, lit: focus === 'copy' });
      if (tab > 0) {
        const tabE = endFor('tab', geo.out.phones);
        strands.push({ S: S('tab'), M: mid(S('tab'), tabE), E: tabE, bundle: 0, phase: 5.1, reach: tab, lines: 2, lit: focus === 'tab' || 'tab' in drag });
      }

      // each output's level glows with what reaches it (written only when it changes)
      const count = { room: 0, phones: 0, kitchen: copy };
      if (live) { for (const id of ids.sources) count[routes[id]] += 1; }
      else { count.room = 3 + (1 - call); count.phones = call + tab; }
      for (const id of ids.outputs) {
        const n = count[id];
        const v = Math.round(clamp(n <= 0.01 ? 0.04 : 0.22 + n * 0.14 + shimmer(time, id.length), 0.04, 1) * 200) / 200;
        if (v !== shown[id]) { shown[id] = v; bars[id].style.transform = `scaleX(${v})`; }
      }
      return strands;
    });
    light.onResize = measure;
    measure();

    // ---- chapters cross-fade with the scroll itself, so the words move exactly as the light does ----
    const chapters = Array.from(document.querySelectorAll('.split__copy .chapter'));
    const spans = [[0, 0.16], [0.16, 0.34], [0.34, 0.54], [0.54, 0.78], [0.78, 1.01]];
    const lastShown = chapters.map(() => -1);
    const showChapters = (p) => {
      chapters.forEach((c, i) => {
        const [a, b] = spans[i] || [1, 1];
        const fin = i === 0 ? 1 : clamp((p - a) / 0.05);
        const fout = i === chapters.length - 1 ? 1 : clamp((b - p) / 0.05);
        const v = Math.round(Math.min(fin, fout) * 100) / 100;
        if (v === lastShown[i]) return;
        lastShown[i] = v;
        const dir = p < a + 0.05 ? 1 : -1;
        c.style.opacity = v;
        c.style.transform = v >= 1 ? 'none' : `translate3d(0, ${(1 - v) * 16 * dir}px, 0)`;
        c.style.visibility = v <= 0 ? 'hidden' : 'visible';
      });
    };

    // ---- the visitor's turn: drag an app onto a speaker, or tap an app and then a speaker ----
    const say = document.querySelector('.split__said');
    const names = { music: 'Music', call: 'The call', game: 'The game', browser: 'The browser', tab: 'The lecture tab',
      room: 'the room speakers', phones: 'the headphones', kitchen: 'the kitchen speaker' };
    let picked = null;
    const setLive = (on) => { if (stage.classList.contains('is-live') !== on) stage.classList.toggle('is-live', on); };
    const pick = (id) => {
      picked = picked === id ? null : id;
      stage.querySelectorAll('.source').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === picked ? 'true' : 'false'));
      stage.classList.toggle('is-picking', !!picked);
      if (picked && say) say.textContent = `Now choose where ${names[picked].replace(/^The /, 'the ')} should play.`;
    };
    const routeTo = (app, out) => {
      const was = routes[app];
      routes[app] = out;
      if (say) say.textContent = was === out ? `${names[app]} already plays on ${names[out]}.` : `${names[app]} now plays on ${names[out]}.`;
      pick(null);
    };
    const hitPlate = (x, y) => {
      for (const id of ids.outputs) {
        const r = geo.plates[id];
        if (x >= r.left - 24 && x <= r.right + 24 && y >= r.top - 24 && y <= r.bottom + 24) return id;
      }
      return null;
    };
    stage.querySelectorAll('.source').forEach((b) => {
      const id = b.dataset.id;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!stage.classList.contains('is-live')) return;
        if (b.dataset.dragged) { delete b.dataset.dragged; return; }
        pick(id);
      });
      // mouse and pen: drag the chip; its strand stretches after it
      b.addEventListener('pointerdown', (e) => {
        if (!motion || !window.gsap || e.pointerType === 'touch' || !stage.classList.contains('is-live')) return;
        const x0 = e.clientX, y0 = e.clientY;
        let moved = false;
        b.setPointerCapture(e.pointerId);
        const qx = gsap.quickTo(b, 'x', { duration: 0.25, ease: 'power3' });
        const qy = gsap.quickTo(b, 'y', { duration: 0.25, ease: 'power3' });
        const move = (ev) => {
          const dx = ev.clientX - x0, dy = ev.clientY - y0;
          if (!moved && Math.hypot(dx, dy) < 6) return;
          moved = true;
          drag[id] = { x: dx, y: dy };
          qx(dx); qy(dy);
          const hit = hitPlate(geo.src[id].x + dx, geo.src[id].y + dy);
          stage.querySelectorAll('.plate').forEach((pl) => pl.classList.toggle('is-target', pl.dataset.id === hit));
        };
        const up = (ev) => {
          b.removeEventListener('pointermove', move);
          b.removeEventListener('pointerup', up);
          b.removeEventListener('pointercancel', up);
          stage.querySelectorAll('.plate').forEach((pl) => pl.classList.remove('is-target'));
          if (!moved) return;
          b.dataset.dragged = '1';
          const dx = ev.clientX - x0, dy = ev.clientY - y0;
          const hit = hitPlate(geo.src[id].x + dx, geo.src[id].y + dy);
          if (hit) routeTo(id, hit);
          const back = { v: 1 };
          gsap.to(b, { x: 0, y: 0, duration: 0.7, ease: 'expo.out' });
          gsap.to(back, { v: 0, duration: 0.7, ease: 'expo.out',
            onUpdate: () => { drag[id] = { x: dx * back.v, y: dy * back.v }; },
            onComplete: () => { delete drag[id]; } });
        };
        b.addEventListener('pointermove', move);
        b.addEventListener('pointerup', up);
        b.addEventListener('pointercancel', up);
      });
    });
    stage.querySelectorAll('.plate').forEach((pl) => pl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (picked) routeTo(picked, pl.dataset.id);
    }));
    document.addEventListener('click', () => { if (picked) pick(null); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picked) pick(null); });

    // ---- smooth scroll, the pin, the reveals ----
    const start = () => {
      const title = document.querySelector('.hero__title');
      if (!motion || !window.gsap || !window.ScrollTrigger || !window.Lenis) {
        root.classList.add('no-pin'); state.p = 1; setLive(true); measure();
        if (title) title.style.visibility = 'visible';
        return;
      }
      gsap.registerPlugin(ScrollTrigger);
      if (window.SplitText) gsap.registerPlugin(SplitText);
      ScrollTrigger.config({ ignoreMobileResize: true });
      const lenis = new Lenis({ lerp: 0.085 });
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
      document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
        const id = a.getAttribute('href');
        const target = id.length > 1 ? document.querySelector(id) : null;
        if (!target && id !== '#top') return;
        e.preventDefault();
        lenis.scrollTo(id === '#top' ? 0 : target, { offset: 0, duration: 1.4 });
      }));
      ScrollTrigger.addEventListener('refresh', measure);

      // hero: lines of the head rise from behind a mask, then the rest settles
      if (window.SplitText && title) {
        const split = SplitText.create(title, { type: 'lines', mask: 'lines' });
        gsap.set(title, { visibility: 'visible' });
        gsap.from(split.lines, { yPercent: 105, duration: 1.15, ease: 'expo.out', stagger: 0.09, delay: 0.1 });
      } else if (title) gsap.set(title, { visibility: 'visible' });
      gsap.from('.hero__lead, .hero__actions', { y: 14, autoAlpha: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, delay: 0.4 });
      // leaving the hero: the head drifts up and dims, and the cable loosens a little (a hint of what comes next)
      gsap.to('.hero__inner', { yPercent: -12, autoAlpha: 0.2, ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
      ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom top', onUpdate: (st) => { hero.out = st.progress; } });

      ScrollTrigger.matchMedia({
        '(min-width: 60rem) and (min-height: 600px)': () => {
          root.classList.remove('no-pin');
          state.p = 0; setLive(false); showChapters(0);
          const proxy = { p: 0 };
          const tween = gsap.to(proxy, {
            p: 1, ease: 'none',
            scrollTrigger: { trigger: '.split', start: 'top top', end: '+=380%', pin: '.split__pin', scrub: 0.8, anticipatePin: 1 },
            onUpdate: () => { state.p = proxy.p; showChapters(proxy.p); setLive(proxy.p >= LIVE_FROM); }
          });
          return () => { tween.scrollTrigger && tween.scrollTrigger.kill(); tween.kill(); };
        },
        '(max-width: 59.99rem), (max-height: 599px)': () => {
          // phones and short windows: no pin; the finished picture, the steps as a list, and the visitor's turn
          root.classList.add('no-pin');
          chapters.forEach((c) => { c.style.opacity = ''; c.style.transform = ''; c.style.visibility = ''; });
          state.p = 1; setLive(true);
        }
      });

      // the sections below: their heads rise from behind a mask once, their rows settle in
      if (window.SplitText) {
        document.querySelectorAll('[data-reveal]').forEach((h) => {
          const split = SplitText.create(h, { type: 'lines', mask: 'lines' });
          gsap.from(split.lines, { yPercent: 105, duration: 1, ease: 'expo.out', stagger: 0.08,
            scrollTrigger: { trigger: h, start: 'top 85%', once: true } });
        });
      }
      // the problem statement: its words brighten in reading order as it scrolls through the screen
      const statement = document.querySelector('[data-words]');
      if (window.SplitText && statement) {
        const words = SplitText.create(statement, { type: 'words' }).words;
        gsap.fromTo(words, { opacity: 0.16 }, { opacity: 1, ease: 'none', stagger: 0.12,
          scrollTrigger: { trigger: statement, start: 'top 80%', end: 'bottom 45%', scrub: 0.6 } });
      }
      gsap.utils.toArray('.pain').forEach((row, i) => {
        gsap.from(row, { y: 24, autoAlpha: 0, duration: 0.9, delay: i * 0.08, ease: 'expo.out', scrollTrigger: { trigger: '.pains', start: 'top 85%', once: true } });
      });
      gsap.utils.toArray('.setup-row, .facts__list > div').forEach((row) => {
        gsap.from(row, { y: 24, autoAlpha: 0, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: row, start: 'top 90%', once: true } });
      });
      document.fonts?.ready.then(() => { ScrollTrigger.refresh(); measure(); });
    };
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  }

  // ---- who it is for: pick a person, the strands re-route to their setup ----
  const panel = document.querySelector('.people__panel');
  if (panel) {
    const PEOPLE = {
      stream: { chips: ['Game', 'Music', 'Team chat'], plates: [['Speakers', 'Captured by the stream'], ['Headset', 'Only you hear it'], ['TV', 'Not in use']], routes: [0, 0, 1],
        line: 'Viewers hear the game and the music. Your team chat stays in your headset.' },
      game: { chips: ['Game', 'Team chat', 'Music'], plates: [['Speakers', 'The game fills the room'], ['Headset', 'Chat and your music'], ['TV', 'Not in use']], routes: [0, 1, 1],
        line: 'The game fills the room. Team chat and your own music stay in the headset.' },
      work: { chips: ['Calls', 'Music', 'Notifications'], plates: [['Headset', 'Calls only'], ['Speakers', 'Music, kept low'], ['TV', 'Not in use']], routes: [0, 1, 1],
        line: 'Calls in your headset. Music keeps playing in the room, quietly.' },
      home: { chips: ['Cartoons', 'Your show', 'Music'], plates: [['TV', 'In the living room'], ['Headphones', 'Just for you'], ['Kitchen speaker', 'While you cook']], routes: [0, 1, 2],
        line: 'Cartoons on the TV, your show in your headphones, music in the kitchen.' }
    };
    const chips = Array.from(panel.querySelectorAll('.p-chip'));
    const plates = Array.from(panel.querySelectorAll('.p-plate'));
    const line = document.getElementById('people-line');
    const tabs = Array.from(document.querySelectorAll('.person'));
    const geo = { src: [], out: [] };
    let current = PEOPLE.stream;
    const ends = [];
    const lit = [0, 0, 0];
    const measure = () => {
      const p = panel.getBoundingClientRect();
      chips.forEach((c, i) => { const r = c.getBoundingClientRect(); geo.src[i] = { x: r.right - p.left, y: r.top + r.height / 2 - p.top }; });
      plates.forEach((c, i) => { const r = c.getBoundingClientRect(); geo.out[i] = { x: r.left - p.left, y: r.top + r.height / 2 - p.top }; });
    };
    const light = new Light(panel.querySelector('.people__light'), () => {
      if (!geo.out.length) return [];
      return current.routes.map((to, i) => {
        const target = geo.out[to];
        const e = ends[i] || (ends[i] = { x: target.x, y: target.y });
        e.x += (target.x - e.x) * 0.09; e.y += (target.y - e.y) * 0.09;
        lit[i] = Math.max(0, lit[i] - 0.012);
        // the personal output (the second plate: headset or headphones) is the one lit
        return { S: geo.src[i], M: mid(geo.src[i], e), E: e, bundle: 0, phase: i * 2.1, lines: 3, lit: to === 1 || lit[i] > 0.02, speed: 0.08, specks: 7 };
      });
    });
    light.onResize = measure;
    measure();
    const paintPlates = (who) => plates.forEach((pl, j) => pl.classList.toggle('idle', !who.routes.includes(j)));
    paintPlates(current);
    const show = (key, focus) => {
      const who = PEOPLE[key];
      if (!who || who === current) return;
      tabs.forEach((t) => {
        const on = t.dataset.person === key;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (on) { panel.setAttribute('aria-labelledby', t.id); if (focus) t.focus(); }
      });
      const before = current;
      current = who;
      who.routes.forEach((to, i) => { if (before.routes[i] !== to || before.chips[i] !== who.chips[i]) lit[i] = 1; });
      const swap = () => {
        chips.forEach((c, i) => { c.textContent = who.chips[i]; });
        plates.forEach((pl, j) => { pl.querySelector('.p-plate__name').textContent = who.plates[j][0]; pl.querySelector('.p-plate__note').textContent = who.plates[j][1]; });
        line.textContent = who.line;
        paintPlates(who);
        requestAnimationFrame(measure);
      };
      if (motion && window.gsap) {
        gsap.timeline()
          .to([...chips, ...plates.map((p) => p.firstElementChild), ...plates.map((p) => p.lastElementChild), line], { autoAlpha: 0, y: -6, duration: 0.16, ease: 'power2.in', stagger: 0.012 })
          .add(swap)
          .to([...chips, ...plates.map((p) => p.firstElementChild), ...plates.map((p) => p.lastElementChild), line], { autoAlpha: 1, y: 0, duration: 0.45, ease: 'expo.out', stagger: 0.02 });
      } else swap();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => show(t.dataset.person, false));
      t.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        let to = step ? (i + step + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
        if (to < 0) return;
        e.preventDefault();
        show(tabs[to].dataset.person, true);
      });
    });
    document.fonts?.ready.then(measure);
  }

  // ---- the download band: every sound in its own lane, at rest ----
  const dlCanvas = document.querySelector('.download__light');
  if (dlCanvas) {
    new Light(dlCanvas, (w, h) => [0.42, 0.56, 0.7, 0.84].map((y, i) => {
      const S = { x: -60, y: h * (y - 0.18 + i * 0.03) }, E = { x: w + 60, y: h * y };
      return { S, M: { x: w * 0.5, y: (S.y + E.y) / 2 }, E, bundle: 0, phase: i * 1.4, lines: 2, lit: i === 1, speed: 0.05, specks: 5, alpha: 0.8 };
    }));
  }
})();
