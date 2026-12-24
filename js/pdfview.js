// Показ страниц PDF как есть: лента с подгрузкой, щипок и двойное касание для увеличения.
import { openPdf } from './parse-pdf.js';
import { clamp, el } from './util.js';

const MAX_PIXELS = 7e6; // у iOS жёсткий общий лимит памяти на canvas

export class PdfView {
  constructor(box, ratios, { onPage, onTap }) {
    this.box = box;
    this.zoom = 1;
    this.onPage = onPage;
    this.inner = el('div', 'pdf-in');
    this.pages = ratios.map((r, i) => {
      const d = el('div', 'pg');
      d.dataset.n = i + 1;
      d.style.aspectRatio = `1 / ${r}`;
      this.inner.append(d);
      return d;
    });
    box.replaceChildren(this.inner);
    this.live = new Map();
    this.io = new IntersectionObserver(es => {
      for (const e of es) e.isIntersecting ? this.draw(e.target) : this.drop(e.target);
    }, { root: box, rootMargin: '60% 0px' });
    this.ac = new AbortController();
    const on = (t, f, o = {}) => box.addEventListener(t, f, { signal: this.ac.signal, ...o });
    on('scroll', () => { const p = this.page; if (p !== this.last) { this.last = p; this.onPage(p); } }, { passive: true });
    this.gestures(on, onTap);
  }

  async open(blob) {
    this.doc = await openPdf(new Uint8Array(await blob.arrayBuffer()));
    if (this.dead) return this.doc.destroy();
    for (const p of this.pages) this.io.observe(p);
  }

  get page() {
    const mid = this.box.scrollTop + this.box.clientHeight * 0.35;
    let a = 0, b = this.pages.length - 1;
    if (this.box.scrollTop > 0 && this.box.scrollTop + this.box.clientHeight >= this.box.scrollHeight - 12) return b + 1;
    while (a < b) { const m = (a + b + 1) >> 1; this.pages[m].offsetTop <= mid ? a = m : b = m - 1; }
    return a + 1;
  }

  goTo(n) {
    const p = this.pages[clamp(n, 1, this.pages.length) - 1];
    if (p) this.box.scrollTop = p.offsetTop;
    this.last = n;
  }

  async draw(div) {
    if (this.live.has(div) || !this.doc) return;
    const job = {};
    this.live.set(div, job);
    try {
      const page = await this.doc.getPage(+div.dataset.n);
      if (this.live.get(div) !== job) return;
      const v1 = page.getViewport({ scale: 1 });
      const dpr = Math.min(devicePixelRatio || 1, 3);
      const scale = Math.min(div.clientWidth * dpr / v1.width, Math.sqrt(MAX_PIXELS / (v1.width * v1.height)));
      const viewport = page.getViewport({ scale }), c = document.createElement('canvas');
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      job.task = page.render({ canvasContext: c.getContext('2d'), viewport });
      await job.task.promise;
      if (this.live.get(div) !== job) { c.width = c.height = 0; return; }
      const old = div.querySelector('canvas');
      div.replaceChildren(c);
      if (old) old.width = old.height = 0;
      job.canvas = c;
    } catch (e) { if (e?.name !== 'RenderingCancelledException') console.warn(e); }
  }

  drop(div, keep) {
    const job = this.live.get(div);
    if (!job) return;
    this.live.delete(div);
    if (!job.canvas) job.task?.cancel();
    if (!keep) for (const c of div.querySelectorAll('canvas')) { c.width = c.height = 0; c.remove(); }
  }

  /** Новый масштаб, при котором точка (x, y) экрана остаётся на месте. */
  setZoom(z, x, y) {
    z = clamp(z, 1, 4);
    const k = z / this.zoom, { scrollLeft, scrollTop } = this.box;
    this.inner.style.transform = '';
    if (Math.abs(k - 1) < 0.01) return;
    this.zoom = z;
    this.inner.style.width = z * 100 + '%';
    this.box.scrollLeft = (scrollLeft + x) * k - x;
    this.box.scrollTop = (scrollTop + y) * k - y;
    for (const d of [...this.live.keys()]) { this.drop(d, true); this.draw(d); }
  }

  gestures(on, onTap) {
    let pinch = null, tap = null, tapTimer;
    const at = e => { const r = this.box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const info = e => {
      const [a, b] = e.touches, r = this.box.getBoundingClientRect();
      return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
    };
    on('touchstart', e => { if (e.touches.length === 2) { pinch = { ...info(e), k: 1 }; tap = null; e.preventDefault(); } }, { passive: false });
    on('touchmove', e => {
      if (!pinch) return;
      e.preventDefault();
      if (e.touches.length < 2) return;
      pinch.k = clamp(info(e).d / pinch.d, 1 / this.zoom, 4 / this.zoom);
      const ox = this.box.scrollLeft + pinch.x, oy = this.box.scrollTop + pinch.y;
      this.inner.style.transform = `translate(${ox * (1 - pinch.k)}px,${oy * (1 - pinch.k)}px) scale(${pinch.k})`;
    }, { passive: false });
    on('touchend', e => { if (pinch && e.touches.length < 2) { const p = pinch; pinch = null; this.setZoom(this.zoom * p.k, p.x, p.y); } });
    on('gesturestart', e => e.preventDefault(), { passive: false });
    on('wheel', e => { if (e.ctrlKey) { e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY / 200), ...at(e)); } }, { passive: false });
    on('pointerdown', e => { tap = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
    on('pointercancel', () => { tap = null; });
    on('pointerup', e => {
      if (!tap || pinch || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8 || e.timeStamp - tap.t > 350) return;
      const p = at(e);
      if (tapTimer) {
        clearTimeout(tapTimer);
        tapTimer = null;
        this.setZoom(this.zoom > 1.05 ? 1 : 2.2, ...p);
      } else tapTimer = setTimeout(() => { tapTimer = null; onTap(); }, 240);
    });
  }

  destroy() {
    this.dead = true;
    this.ac.abort();
    this.io.disconnect();
    for (const d of [...this.live.keys()]) this.drop(d);
    this.doc?.destroy();
    this.box.replaceChildren();
  }
}
