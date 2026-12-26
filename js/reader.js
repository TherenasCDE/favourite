import { $, $$, el, icon, plain, clamp, debounce, toast, openSheet } from './util.js';
import { tr, pages, lang } from './i18n.js';
import { getContent, getFile, getState, setState, settings, saveSettings } from './db.js';
import { applyTheme, isDark, FONTS, THEMES } from './theme.js';
import { detectLang } from './lang.js';
import * as quotes from './quotes.js';
import * as speech from './speech.js';
import * as pace from './pace.js';
import * as recap from './recap.js';

const CPM = 1100; // знаков в минуту — средняя скорость чтения
const reader = $('#reader'), stage = $('#stage'), strip = $('#strip'), pdfBox = $('#pdf');

let R = null; // открытая книга
let anim = null; // идущая анимация листания

/* ═════════ Открытие и закрытие ═════════ */

export async function openReader(meta, onClose) {
  const content = await getContent(meta.id);
  if (!content) throw new Error('Книга не найдена в памяти');
  content.lang = meta.lang || detectLang(content.blocks); // книги, добавленные раньше, помечены только ru/en/uk
  const state = getState(meta.id);
  state.opened = Date.now();
  state.pos ||= { b: 0, o: 0, pg: 1 };
  const cum = [0];
  for (const b of content.blocks) cum.push(cum.at(-1) + b.n);
  R = { meta, c: content, state, cum, total: Math.max(1, cum.at(-1)), onClose, urls: [], cur: null, prev: null, next: null, pdf: null, back: null };
  R.view = meta.scanned ? 'orig' : (meta.format === 'PDF' && state.view) || 'text';
  saveSettings({ last: meta.id });
  reader.hidden = false;
  reader.classList.remove('bars');
  $('#library').hidden = true;
  $('#rTitle').textContent = meta.title;
  $('#rReturn').hidden = true;
  applyTheme(true);
  await showView();
  wake();
  if (R) recap.visit(R, percent);
}

export function closeReader() {
  if (!R) return;
  speech.stop();
  pace.stop();
  quotes.reset();
  finish();
  save.cancel();
  setState(R.meta.id, R.state);
  R.pdf?.destroy();
  R.urls.forEach(u => u && URL.revokeObjectURL(u));
  strip.replaceChildren();
  const done = R.onClose;
  R = null;
  lock?.release().catch(() => {});
  lock = null;
  saveSettings({ last: null });
  reader.hidden = true;
  $('#library').hidden = false;
  applyTheme(false);
  done();
}

let lock = null;
async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* экран погаснет как обычно */ } }

const save = debounce(() => R && setState(R.meta.id, R.state), 250);
document.addEventListener('visibilitychange', () => {
  if (!R) return;
  if (document.hidden) setState(R.meta.id, R.state);
  else { wake(); if (recap.needed(R.state)) recap.visit(R, percent); }
});
addEventListener('pagehide', () => R && setState(R.meta.id, R.state));

async function showView() {
  const orig = R.view === 'orig';
  reader.classList.toggle('orig', orig);
  stage.hidden = orig;
  pdfBox.hidden = !orig;
  const vb = $('#rView');
  vb.hidden = R.meta.format !== 'PDF' || R.meta.scanned;
  $('span', vb).textContent = tr(orig ? 'Как книга' : 'Страницы PDF');
  $('#rSay').hidden = $('#rPace').hidden = orig;
  if (orig) { speech.stop(); pace.stop(); }
  pace.ruler();
  $('#rSearch').hidden = R.meta.scanned;
  if (orig) {
    strip.replaceChildren();
    R.cur = R.prev = R.next = null;
    if (!R.pdf) {
      const r = R;
      const { PdfView } = await import('./pdfview.js');
      if (R !== r) return;
      R.pdf = new PdfView(pdfBox, R.meta.ratios, { onPage: origMoved, onTap: toggleBars });
      const pg = R.state.pos.pg || 1;
      R.pdf.goTo(pg);
      origMoved(pg);
      try {
        const f = await getFile(R.meta.id);
        if (R !== r) return;
        await r.pdf.open(f.blob);
      } catch (e) { toast(tr(e.message || 'Не удалось открыть страницы')); }
    }
    invert();
  } else {
    R.pdf?.destroy();
    R.pdf = null;
    relayout();
  }
}

function origMoved(pg) {
  if (pg === R.state.pos.pg && R.state.pct) { paint(); return; } // та же страница — точное место в тексте сохраняем
  const b = R.c.blocks.findIndex(x => x.pg >= pg);
  R.state.pos = { b: b < 0 ? Math.max(0, R.c.blocks.length - 1) : b, o: 0, pg };
  R.state.pct = R.meta.pages > 1 ? (pg - 1) / (R.meta.pages - 1) : 1;
  save();
  paint();
}

const invert = () => pdfBox.classList.toggle('inv', settings.invert && isDark());

/* ═════════ Вёрстка части книги ═════════ */

function flowHTML(sec, colW, H) {
  let out = '';
  for (let i = sec.from; i < sec.to; i++) {
    const b = R.c.blocks[i];
    const cls = (b.a ? b.a + ' ' : '') + (b.gap ? 'gap ' : '');
    if (b.k === 'img') {
      const im = R.c.images[b.i];
      const w = Math.min(im.w, colW, (H * 0.94) / im.h * im.w);
      R.urls[b.i] ||= URL.createObjectURL(new Blob([im.data], { type: im.type }));
      out += `<div class="img" data-b="${i}"><img alt="" src="${R.urls[b.i]}" style="width:${w | 0}px;height:${(w * im.h / im.w) | 0}px"></div>`;
    } else if (b.k === 'tbl') out += `<div class="tbl" data-b="${i}">${b.h}</div>`;
    else if (b.k === 'li') out += `<p class="li ${cls}${(b.m || '').length > 4 ? 'wide' : ''}" style="--l:${b.l || 0}" data-m="${b.m.replace(/"/g, '&quot;')}" data-b="${i}">${b.h}</p>`;
    else if (b.k === 'p') out += `<p class="${cls}" data-b="${i}">${b.h}</p>`;
    else out += `<div class="${b.k} ${cls}" role="heading" aria-level="${b.k[1]}" data-b="${i}">${b.h}</div>`;
  }
  return out;
}

const paged = () => settings.flow === 'pages';
const secOf = b => {
  const s = R.c.sections;
  let lo = 0, hi = s.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; s[m].from <= b ? lo = m : hi = m - 1; }
  return lo;
};

function measure() {
  R.W = stage.clientWidth;
  R.H = stage.clientHeight;
  R.m = Math.max(settings.margin, Math.round((R.W - 640) / 2));
  R.colW = R.W - R.m * 2;
}

function makeFlow(s) {
  const e = el('div', 'flow');
  e.lang = R.c.lang;
  if (paged()) e.style.cssText = `width:${R.colW}px;margin-left:${R.m}px;column-width:${R.colW}px;column-gap:${R.m * 2}px;left:0`;
  else e.style.cssText = `width:${R.colW}px;margin:0 auto`;
  e.innerHTML = flowHTML(R.c.sections[s], R.colW, R.H);
  strip.append(e);
  const f = { s, el: e, page: 0, pages: 1 };
  if (paged()) {
    const last = e.lastElementChild;
    f.pages = last ? Math.max(1, Math.max(...rects(last).map(r => pageOfRect(f, r))) + 1) : 1;
  } else {
    if (s > 0) e.prepend(chapterBtn(tr('Предыдущая часть'), s - 1, true));
    if (s < R.c.sections.length - 1) e.append(chapterBtn(tr('Читать дальше'), s + 1));
  }
  return f;
}

function chapterBtn(text, s, end) {
  const b = el('button', 'btn next-ch' + (end ? '' : ' primary'), text);
  b.onclick = () => { load(s); if (end) stage.scrollTop = stage.scrollHeight; moved(); };
  return b;
}

function rects(node) {
  const img = $('img', node);
  if (img) return [img.getBoundingClientRect()];
  const r = document.createRange();
  r.selectNodeContents(node);
  const a = [...r.getClientRects()].filter(x => x.height > 0);
  return a.length ? a : [node.getBoundingClientRect()];
}
const pageOfRect = (f, r) => Math.max(0, Math.floor((r.left - f.el.getBoundingClientRect().left + 2) / R.W));

/** Прямоугольник символа o внутри блока. */
function charRect(node, o) {
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let t, last = null;
  while ((t = w.nextNode())) {
    if (o < t.length) {
      const r = document.createRange();
      for (let i = o; i < Math.min(t.length, o + 40); i++) {
        r.setStart(t, i);
        r.setEnd(t, i + 1);
        const q = [...r.getClientRects()].find(x => x.height > 0);
        if (q) return q;
      }
      o = 0;
    } else o -= t.length;
    last = t;
  }
  return last ? rects(node).at(-1) : rects(node)[0];
}

/** Первая позиция { b, o }, для символа которой выполняется pred (pred монотонен по тексту). */
function firstPos(f, pred) {
  const nodes = $$('[data-b]', f.el);
  let lo = 0, hi = nodes.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; pred(rects(nodes[m]).at(-1)) ? hi = m : lo = m + 1; }
  const n = nodes[lo], b = +n.dataset.b, len = n.textContent.length;
  if (R.c.blocks[b].k === 'img' || !len || pred(charRect(n, 0))) return { b, o: 0 };
  let a = 0, z = len - 1;
  while (a < z) { const m = (a + z) >> 1; pred(charRect(n, m)) ? z = m : a = m + 1; }
  return { b, o: a };
}

function load(s) {
  strip.replaceChildren();
  R.prev = R.next = null;
  R.cur = makeFlow(s);
  stage.scrollTop = 0;
  place();
  quotes.paint();
}

/** Соседние части стоят слева и справа от текущей, поэтому листание между главами такое же плавное. */
function place() {
  strip.style.transition = 'none';
  if (!paged()) { strip.style.transform = ''; return; }
  R.cur.el.style.left = '0px';
  if (R.prev) R.prev.el.style.left = -R.prev.pages * R.W + 'px';
  if (R.next) R.next.el.style.left = R.cur.pages * R.W + 'px';
  shift(0);
}
const shift = dx => { strip.style.transform = `translate3d(${-R.cur.page * R.W + dx}px,0,0)`; };

function neighbour(d) {
  const s = R.cur.s + d;
  if (s < 0 || s >= R.c.sections.length) return null;
  const key = d < 0 ? 'prev' : 'next';
  if (!R[key]) {
    R[key] = makeFlow(s);
    R[key].el.style.left = (d < 0 ? -R[key].pages : R.cur.pages) * R.W + 'px';
    quotes.paint();
  }
  return R[key];
}

function relayout() {
  if (!R || R.view !== 'text' || !R.c.blocks.length) return;
  finish();
  reader.style.setProperty('--rf', FONTS[settings.font]?.[1] || FONTS.newyork[1]);
  reader.style.setProperty('--rs', settings.size + 'px');
  reader.style.setProperty('--rl', settings.leading);
  stage.classList.toggle('scroll', !paged());
  stage.classList.toggle('justify', settings.justify);
  measure();
  if (!R.W) return;
  load(secOf(R.state.pos.b));
  seek(R.state.pos);
  pace.forget();
  moved(true);
  speech.paint();
  pace.relaid();
}

/** Прокрутить/перелистнуть уже загруженную часть к позиции. */
function seek(pos) {
  const n = $(`[data-b="${pos.b}"]`, R.cur.el);
  if (!n) return;
  const r = pos.o ? charRect(n, pos.o) : rects(n)[0];
  if (paged()) { R.cur.page = clamp(pageOfRect(R.cur, r), 0, R.cur.pages - 1); shift(0); }
  else stage.scrollTop += (pos.o ? r.top : n.getBoundingClientRect().top) - stage.getBoundingClientRect().top - (pos.b === R.c.sections[R.cur.s].from ? 80 : 6);
}

/* ═════════ Листание ═════════ */

function turn(d, from = 0) {
  if (!R?.cur) return false;
  if (!paged()) { stage.scrollBy({ top: d * stage.clientHeight * 0.88, behavior: 'smooth' }); return true; }
  finish();
  const t = R.cur.page + d;
  if ((t < 0 && !neighbour(-1)) || (t >= R.cur.pages && !neighbour(1))) {
    if (t > 0) { R.state.pct = 1; save(); paint(); if (!from) toast(tr('Это последняя страница')); }
    slide(0);
    return false;
  }
  R.cur.page = t;
  R.dir = d;
  slide(from);
  return true;
}

function slide(from) {
  if (!settings.animate && !from) { anim = 1; finish(); return; }
  strip.getBoundingClientRect(); // зафиксировать начальное положение
  strip.style.transition = 'transform .26s cubic-bezier(.25,.8,.35,1)';
  shift(0);
  anim = setTimeout(finish, 270);
}

function finish() {
  if (!anim) return;
  clearTimeout(anim);
  anim = null;
  if (!R?.cur) return;
  if (R.cur.page < 0) {
    R.next?.el.remove();
    R.next = R.cur;
    R.cur = R.prev;
    R.prev = null;
    R.cur.page = R.cur.pages - 1;
  } else if (R.cur.page >= R.cur.pages) {
    R.prev?.el.remove();
    R.prev = R.cur;
    R.cur = R.next;
    R.next = null;
    R.cur.page = 0;
  }
  place();
  moved();
}

let warm;
let auto = false; // страницу перелистнул голос, а не читатель
function moved(keepPos) {
  if (!R?.cur) return;
  if (!keepPos) {
    const top = stage.getBoundingClientRect().top + 4, f = R.cur;
    R.state.pos = firstPos(f, paged() ? r => pageOfRect(f, r) >= f.page : r => r.bottom > top + 4);
  }
  const { b, o } = R.state.pos;
  R.state.pos.pg = R.c.blocks[b]?.pg;
  const lastSec = R.cur.s === R.c.sections.length - 1;
  const atEnd = lastSec && (paged() ? R.cur.page === R.cur.pages - 1 : stage.scrollTop + stage.clientHeight > stage.scrollHeight - 30);
  R.state.pct = atEnd ? 1 : clamp((R.cum[b] + o) / R.total, 0, 1);
  if (!keepPos) R.state.seen = Date.now();
  save();
  paint();
  pace.moved(R.dir < 0);
  R.dir = 0;
  if (!keepPos && paged() && !auto) speech.reseat(R.state.pos);
  auto = false;
  clearTimeout(warm);
  if (paged()) warm = setTimeout(() => { if (R?.cur && !anim && !drag) { neighbour(1); neighbour(-1); } }, 120);
}
stage.addEventListener('scroll', debounce(() => R?.cur && !paged() && moved(), 90), { passive: true });
// Когда выделение тянут к краю, iOS сдвигает содержимое страницы — возвращаем на место
stage.addEventListener('scroll', () => { if (paged() && (stage.scrollLeft || stage.scrollTop)) stage.scrollTo(0, 0); });

/* ═════════ Касания ═════════ */

let down = null, drag = false, fingers = 0;
for (const t of ['touchstart', 'touchend', 'touchcancel']) stage.addEventListener(t, e => { fingers = e.touches.length; }, { passive: true });
const selected = () => !getSelection().isCollapsed;

stage.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button) return;
  CSS.highlights?.delete('find');
  down = { x: e.clientX, y: e.clientY, t: e.timeStamp, sel: selected(), lx: e.clientX, lt: e.timeStamp, v: 0 };
  drag = false;
});
stage.addEventListener('pointermove', e => {
  if (!down || !e.isPrimary || !paged() || e.pointerType === 'mouse') return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  if (!drag) {
    if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.2 || selected()) return;
    finish();
    drag = true;
    strip.style.transition = 'none';
  }
  if (e.timeStamp > down.lt) { down.v = (e.clientX - down.lx) / (e.timeStamp - down.lt); down.lx = e.clientX; down.lt = e.timeStamp; }
  const edge = (dx > 0 && R.cur.page === 0 && !neighbour(-1)) || (dx < 0 && R.cur.page === R.cur.pages - 1 && !neighbour(1));
  shift(edge ? dx * 0.25 : dx);
});
stage.addEventListener('pointercancel', () => { if (drag) slide(1); down = null; drag = false; });
stage.addEventListener('pointerup', e => {
  if (!down || !e.isPrimary) return;
  const d = down, dx = e.clientX - d.x;
  down = null;
  if (drag) {
    drag = false;
    const go = Math.abs(dx) > R.W * 0.22 || (Math.abs(d.v) > 0.3 && Math.sign(d.v) === Math.sign(dx));
    if (go) { reader.classList.remove('bars'); turn(dx < 0 ? 1 : -1, 1); } else slide(1);
    return;
  }
  if (Math.hypot(dx, e.clientY - d.y) > 9 || e.timeStamp - d.t > 380) return;
  if (d.sel || selected()) { getSelection().removeAllRanges(); return; }
  if (e.target.closest('button')) return;
  const fn = e.target.closest('.fn');
  if (fn) {
    $('#noteBody').innerHTML = R.c.notes[fn.dataset.n] || tr('Текст примечания не найден');
    openSheet($('#noteSheet'));
    return;
  }
  const x = (e.clientX - stage.getBoundingClientRect().left) / R.W;
  if (paged() && (x < 0.28 || x > 0.72)) { reader.classList.remove('bars'); go(x < 0.5 ? -1 : 1); return; }
  const q = !reader.classList.contains('bars') && quotes.hit(e.clientX, e.clientY);
  if (q) quotes.edit(q); else toggleBars();
});

/** Шаг вперёд или назад: сначала линейка, потом страница. */
const go = d => pace.step(d) || turn(d);

function toggleBars() {
  reader.classList.toggle('bars');
  if (reader.classList.contains('bars')) $('#rReturn').hidden = true;
}

document.addEventListener('keydown', e => {
  if (!R || document.querySelector('dialog[open]') || e.target.matches('input,textarea,select')) return;
  if (['ArrowRight', 'PageDown', ' '].includes(e.key) && R.view === 'text') { e.preventDefault(); go(1); }
  else if (['ArrowLeft', 'PageUp'].includes(e.key) && R.view === 'text') { e.preventDefault(); go(-1); }
  else if (e.key === 'Escape') closeReader();
});

/* ═════════ Подписи, ползунок, закладки ═════════ */

function chapterAt(pos) {
  let hit = -1;
  R.c.toc.forEach((t, i) => { if (R.view === 'orig' ? t.pg <= pos.pg : t.b != null && t.b <= pos.b) hit = i; });
  return hit;
}

function duration(chars) {
  const m = Math.max(1, Math.round(chars / CPM));
  const h = Math.floor(m / 60);
  return [h && tr('{h} ч', { h }), (m % 60 || !h) && tr('{m} мин', { m: m % 60 })].filter(Boolean).join(' ');
}
const percent = p => (p >= 1 ? 100 : Math.min(99, Math.floor(p * 100))) + '%';

function marksHere() {
  return R.state.marks.filter(m => {
    if (R.view === 'orig') return m.pg === R.state.pos.pg;
    if (m.b == null || secOf(m.b) !== R.cur?.s) return false;
    const n = $(`[data-b="${m.b}"]`, R.cur.el);
    if (!n) return false;
    const r = m.o ? charRect(n, m.o) : rects(n)[0];
    if (paged()) return pageOfRect(R.cur, r) === R.cur.page;
    const s = stage.getBoundingClientRect();
    return r.bottom > s.top && r.top < s.bottom;
  });
}

function paint() {
  const { pos, pct } = R.state, ch = chapterAt(pos), title = ch >= 0 ? R.c.toc[ch].t : '';
  $('#rHead').textContent = title || R.meta.title;
  paintFoot();
  const s = $('#scrub');
  s.value = pct * 1000;
  s.style.setProperty('--v', pct * 100);
  $('#scrubLabel').textContent = R.view === 'orig' ? tr('Страница {a} из {b}', { a: pos.pg, b: R.meta.pages }) : tr('{p}, осталось {d}', { p: percent(pct), d: duration(R.total * (1 - pct)) });
  const on = marksHere().length > 0;
  reader.classList.toggle('marked', on);
  $('#rMark').setAttribute('aria-pressed', on);
}

/** Подпись внизу страницы по выбору читателя. */
function footText(kind) {
  const { pos, pct } = R.state;
  if (kind === 'none') return '';
  if (kind === 'clock') return new Date().toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });
  if (kind === 'percent') return percent(pct);
  if (R.view === 'orig') return tr('Страница {a} из {b}', { a: pos.pg, b: R.meta.pages });
  const at = R.cum[pos.b] + pos.o;
  if (kind !== 'book' && chapterAt(pos) >= 0) {
    if (kind === 'chapter' && paged()) {
      const n = R.cur.pages - R.cur.page - 1;
      return n > 0 ? tr('{d} до конца главы', { d: pages(n) }) : tr('Последняя страница главы');
    }
    return tr('{d} до конца главы', { d: duration(R.cum[R.c.sections[R.cur.s].to] - at) });
  }
  return pct < 1 ? tr('{d} до конца книги', { d: duration(R.total - at) }) : tr('Конец книги');
}
function paintFoot() {
  if (!R || (R.view === 'text' && !R.cur)) return;
  $('#fLeft').textContent = footText(settings.footL);
  $('#fRight').textContent = footText(settings.footR);
}
setInterval(() => { if (R && !document.hidden && [settings.footL, settings.footR].includes('clock')) paintFoot(); }, 5000);

/** Прыжок по книге с возможностью вернуться. */
function jump(pos, back = true) {
  if (back) {
    R.back = { ...R.state.pos, pct: R.state.pct };
    const r = $('#rReturn');
    r.innerHTML = icon('undo') + tr('Вернуться на {p}', { p: percent(R.back.pct) });
    r.hidden = false;
    clearTimeout(jump.t);
    jump.t = setTimeout(() => { r.hidden = true; }, 9000);
  }
  if (R.view === 'orig') { R.pdf?.goTo(pos.pg || 1); origMoved(pos.pg || 1); return; }
  finish();
  const s = secOf(pos.b);
  if (s !== R.cur.s) load(s);
  seek(pos);
  R.state.pos = { b: pos.b, o: pos.o || 0 };
  R.state.seen = Date.now();
  moved(true);
  speech.reseat(R.state.pos);
}

$('#rReturn').onclick = () => { $('#rReturn').hidden = true; if (R.back) jump(R.back, false); };

function posAt(p) {
  if (R.view === 'orig') return { pg: Math.round(p * (R.meta.pages - 1)) + 1 };
  const target = p * R.total;
  let lo = 0, hi = R.c.blocks.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; R.cum[m] <= target ? lo = m : hi = m - 1; }
  return { b: lo, o: R.c.blocks[lo].k === 'img' ? 0 : clamp(Math.floor(target - R.cum[lo]), 0, Math.max(0, R.c.blocks[lo].n - 1)) };
}
$('#scrub').addEventListener('input', e => {
  const p = e.target.value / 1000, pos = posAt(p), ch = chapterAt(pos);
  e.target.style.setProperty('--v', p * 100);
  $('#scrubLabel').textContent = (R.view === 'orig' ? tr('Страница {a}', { a: pos.pg }) : percent(p)) + (ch >= 0 ? ` · ${R.c.toc[ch].t}` : '');
});
$('#scrub').addEventListener('change', e => jump(posAt(e.target.value / 1000)));

$('#rMark').onclick = () => {
  const here = marksHere();
  if (here.length) R.state.marks = R.state.marks.filter(m => !here.includes(m));
  else {
    const { b, o, pg } = R.state.pos, ch = chapterAt(R.state.pos);
    const text = R.c.blocks[b] ? plain(R.c.blocks[b].h).slice(o || 0).trim().slice(0, 110) : '';
    R.state.marks.push({ b: R.meta.scanned ? null : b, o: o || 0, pg, pct: R.state.pct, text: R.view === 'orig' && R.meta.scanned ? '' : text, ch: ch >= 0 ? R.c.toc[ch].t : '', at: Date.now() });
  }
  setState(R.meta.id, R.state);
  paint();
};

$('#rBack').onclick = closeReader;
$('#rView').onclick = async () => {
  R.view = R.view === 'orig' ? 'text' : 'orig';
  R.state.view = R.view;
  reader.classList.remove('bars');
  $('#rReturn').hidden = true;
  save();
  await showView();
};

/* ═════════ Оглавление и закладки ═════════ */

let tab = 'toc';
function fillToc() {
  const list = $('#tocList');
  list.replaceChildren();
  for (const b of $$('#tocTabs button')) b.setAttribute('aria-checked', b.dataset.v === tab);
  if (tab === 'toc') {
    const cur = chapterAt(R.state.pos);
    if (!R.c.toc.length) list.append(el('p', 'empty-note', tr('В этом файле нет глав. Перемещайтесь ползунком внизу экрана или ставьте закладки.')));
    R.c.toc.forEach((t, i) => {
      const b = el('button');
      const name = el('span', '', t.t);
      name.style.paddingLeft = t.l * 18 + 'px';
      const pct = t.b != null ? percent(R.cum[t.b] / R.total) : '';
      b.append(name, el('span', 'n', R.view === 'orig' ? tr('стр. {a}', { a: t.pg }) : pct));
      if (i === cur) b.setAttribute('aria-current', 'true');
      b.onclick = () => { $('#tocSheet').close(); reader.classList.remove('bars'); jump({ b: t.b ?? 0, o: 0, pg: t.pg }); };
      list.append(b);
    });
    requestAnimationFrame(() => $('[aria-current]', list)?.scrollIntoView({ block: 'center' }));
  } else if (tab === 'quotes') {
    quotes.fill(list, q => { $('#tocSheet').close(); reader.classList.remove('bars'); jump({ b: q.b, o: q.o, pg: q.pg }); });
  } else {
    const marks = [...R.state.marks].sort((a, b) => a.pct - b.pct);
    if (!marks.length) list.append(el('p', 'empty-note', tr('Закладок пока нет. Коснитесь середины страницы и нажмите значок закладки вверху.')));
    for (const m of marks) {
      const row = el('div', 'mk-row'), b = el('button'), s = el('span', '', m.text || tr('Страница {a}', { a: m.pg })), x = el('button', 'mk-del');
      if (m.ch) s.append(el('small', '', m.ch));
      b.append(s, el('span', 'n', percent(m.pct)));
      b.onclick = () => { $('#tocSheet').close(); reader.classList.remove('bars'); jump(m); };
      x.innerHTML = icon('close');
      x.setAttribute('aria-label', tr('Удалить закладку'));
      x.onclick = () => { R.state.marks = R.state.marks.filter(q => q !== m); setState(R.meta.id, R.state); paint(); fillToc(); };
      row.append(b, x);
      list.append(row);
    }
  }
  list.scrollTop = 0;
}
$('#tocTabs').onclick = e => { const v = e.target.dataset.v; if (v) { tab = v; fillToc(); } };
$('#rToc').onclick = () => { tab = 'toc'; openSheet($('#tocSheet')); fillToc(); };

/* ═════════ Поиск ═════════ */

// Поиск не различает ё/е и буквы со значками: «zolty» найдёт «żółty». Длина строки не меняется.
const fold = s => s.toLowerCase().replace(/[ё\u00c0-\u024f]/g, c => ({ ё: 'е', ł: 'l', ø: 'o', æ: 'a', đ: 'd' }[c] || c.normalize('NFD')[0]));
const find = () => {
  const list = $('#findList'), q = fold($('#findInput').value.trim());
  list.replaceChildren();
  if (!R || q.length < 2) return;
  let n = 0;
  outer: for (let i = 0; i < R.c.blocks.length; i++) {
    const raw = plain(R.c.blocks[i].h), t = fold(raw);
    for (let o = t.indexOf(q); o >= 0; o = t.indexOf(q, o + q.length)) {
      if (++n > 200) break outer;
      const b = el('button'), s = el('span'), from = Math.max(0, o - 45);
      s.append((from ? '…' : '') + raw.slice(from, o), el('mark', '', raw.slice(o, o + q.length)), raw.slice(o + q.length, o + q.length + 70));
      b.append(s, el('span', 'n', percent((R.cum[i] + o) / R.total)));
      b.onclick = () => { $('#findSheet').close(); reader.classList.remove('bars'); jump({ b: i, o, pg: R.c.blocks[i].pg }); glow(i, o, q.length); };
      list.append(b);
    }
  }
  const note = !n ? tr('Ничего не нашлось. Попробуйте часть слова.') : n > 200 ? tr('Показаны первые 200 совпадений') : tr('Найдено: {n}', { n });
  list.prepend(el('p', 'empty-note', note));
};
$('#findInput').addEventListener('input', debounce(find, 220));
$('#rSearch').onclick = () => { openSheet($('#findSheet')); $('#findInput').focus(); find(); };

function glow(b, o, len) {
  const n = R.view === 'text' && $(`[data-b="${b}"]`, R.cur.el);
  if (!n) return;
  if (!CSS.highlights || typeof Highlight === 'undefined') {
    n.classList.add('flash');
    setTimeout(() => n.classList.remove('flash'), 1900);
    return;
  }
  const h = new Highlight(rangeFor({ b, o, e: b, eo: o + len }));
  h.priority = 3;
  CSS.highlights.set('find', h);
}

/* ═════════ Общее для цитат, голоса и автолистания ═════════ */

function point(node, o, end) {
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let t, last = null;
  while ((t = w.nextNode())) {
    if (end ? o <= t.length : o < t.length) return [t, o];
    o -= t.length;
    last = t;
  }
  return last ? [last, last.length] : [node, 0];
}

/** Диапазон в загруженных главах по позициям { b, o } — { e, eo }. */
function rangeFor({ b, o, e, eo }) {
  const a = $(`[data-b="${b}"]`, strip), z = $(`[data-b="${e}"]`, strip);
  if (!a || !z) return null;
  const r = document.createRange();
  r.setStart(...point(a, o));
  r.setEnd(...point(z, eo, true));
  return r;
}

/** Держать читаемое вслух место на экране. */
function follow(pos) {
  if (!R?.cur || R.view !== 'text' || drag || anim) return;
  const s = secOf(pos.b);
  if (s !== R.cur.s) {
    if (paged() && s === R.cur.s + 1 && R.cur.page === R.cur.pages - 1) { auto = true; turn(1); return; }
    load(s);
    seek(pos);
    R.state.pos = { ...pos };
    moved(true);
    return;
  }
  const n = $(`[data-b="${pos.b}"]`, R.cur.el), r = n && charRect(n, pos.o);
  if (!r) return;
  if (paged()) {
    const p = pageOfRect(R.cur, r);
    if (p === R.cur.page) return;
    if (p === R.cur.page + 1) { auto = true; turn(1); return; }
    seek(pos);
    R.state.pos = { ...pos };
    moved(true);
  } else {
    const v = stage.getBoundingClientRect();
    if (!fingers && (r.top < v.top || r.bottom > v.bottom - 40)) stage.scrollTo({ top: stage.scrollTop + r.top - v.top - R.H * 0.2, behavior: 'smooth' });
  }
}

/** Строки текущей страницы: верх и низ каждой относительно области чтения. */
function lines() {
  const out = [], top = stage.getBoundingClientRect().top;
  for (let i = R.state.pos.b; i < R.c.sections[R.cur.s].to; i++) {
    const n = $(`[data-b="${i}"]`, R.cur.el);
    let after = true;
    for (const r of rects(n)) {
      const p = pageOfRect(R.cur, r);
      if (p <= R.cur.page) after = false;
      if (p === R.cur.page) out.push({ t: r.top - top, b: r.bottom - top });
    }
    if (after) break;
  }
  out.sort((a, b) => a.t - b.t);
  const rows = [];
  for (const r of out) {
    const l = rows.at(-1);
    if (l && r.t < (l.t + l.b) / 2) l.b = Math.max(l.b, r.b); else rows.push(r);
  }
  return rows;
}

function pageChars() {
  const f = R.cur, here = R.cum[R.state.pos.b] + R.state.pos.o;
  if (f.page >= f.pages - 1) return R.cum[R.c.sections[f.s].to] - here;
  const next = firstPos(f, r => pageOfRect(f, r) > f.page);
  return R.cum[next.b] + next.o - here;
}

function dock(kind) {
  reader.classList.toggle('docked', !!kind);
  $('#sayBar').hidden = kind !== 'say';
  $('#paceBar').hidden = kind !== 'pace';
  if (R) pace.ruler();
}

const api = {
  get R() { return R; },
  paged, turn, rangeFor, follow, lines, pageChars, dock, percent, chapterAt,
  pctAt: p => clamp((R.cum[p.b] + p.o) / R.total, 0, 1),
  speaking: speech.active,
  touching: () => fingers > 0,
  pxPerChar: () => R.cur.el.offsetHeight / Math.max(1, R.c.sections[R.cur.s].chars),
  nextSection: () => { if (R.cur.s >= R.c.sections.length - 1) return false; load(R.cur.s + 1); moved(); return true; },
  say: pos => { pace.stop(); speech.start(pos, true); },
};
quotes.init(api);
speech.init(api);
pace.init(api);
$('#rSay').onclick = () => { reader.classList.remove('bars'); pace.stop(); if (speech.active()) speech.stop(); else speech.start(R.state.pos); };
$('#rPace').onclick = () => { reader.classList.remove('bars'); speech.stop(); if (pace.running()) pace.stop(); else pace.start(); };

/* ═════════ Настройки вида ═════════ */

const group = (box, items, key, draw) => {
  box.replaceChildren();
  for (const [v, d] of Object.entries(items)) {
    const b = el('button');
    b.dataset.v = v;
    b.setAttribute('role', 'radio');
    draw(b, d);
    b.onclick = () => change({ [key]: v });
    box.append(b);
  }
};
const drawThemes = () => group($('#themes'), THEMES, 'theme', (b, [name, bg, ink]) => {
  b.style.background = bg;
  b.style.color = ink;
  b.append(el('b', '', tr('Аа')), el('span', '', tr(name)));
  if (name === 'Авто') b.lastChild.style.cssText = 'color:#FFF;padding-top:3px';
});
group($('#fonts'), FONTS, 'font', (b, [name, stack]) => { b.style.fontFamily = stack; b.textContent = name; });

function syncSettings() {
  for (const [box, key] of [['#themes', 'theme'], ['#fonts', 'font']]) for (const b of $$(box + ' button')) b.setAttribute('aria-checked', b.dataset.v === settings[key]);
  for (const s of $$('#setSheet .seg')) for (const b of $$('button', s)) b.setAttribute('aria-checked', b.dataset.v === String(settings[s.dataset.key]));
  for (const c of $$('#setSheet .sw')) c.checked = settings[c.dataset.key];
  for (const s of $$('#setSheet select')) s.value = settings[s.dataset.key];
  $('#sizeOut').textContent = settings.size;
  $('#dimRange').value = settings.dim;
  $('#dimRange').style.setProperty('--v', settings.dim / 0.7);
  $('#dim').style.opacity = settings.dim / 100;
  if (R) {
    $('#setSheet .text-only').hidden = R.view === 'orig';
    $('#setSheet .orig-only').hidden = R.view !== 'orig';
  }
}

function change(patch) {
  saveSettings(patch);
  syncSettings();
  if ('theme' in patch) applyTheme();
  if ('theme' in patch || 'invert' in patch) invert();
  if ('footL' in patch || 'footR' in patch) paintFoot();
  if ('ruler' in patch && R) { pace.forget(); pace.ruler(); pace.relaid(); }
  if (['font', 'size', 'leading', 'margin', 'justify', 'flow'].some(k => k in patch)) relayout();
}
for (const s of $$('#setSheet .seg')) s.onclick = e => {
  const v = e.target.dataset.v;
  if (v) change({ [s.dataset.key]: isNaN(v) ? v : +v });
};
for (const c of $$('#setSheet .sw')) c.onchange = () => change({ [c.dataset.key]: c.checked });
for (const s of $$('#setSheet select')) s.onchange = () => change({ [s.dataset.key]: s.value });
$('#sizeDown').onclick = () => change({ size: Math.max(13, settings.size - 1) });
$('#sizeUp').onclick = () => change({ size: Math.min(40, settings.size + 1) });
$('#dimRange').oninput = e => change({ dim: +e.target.value });
$('#rSet').onclick = () => { reader.classList.remove('bars'); syncSettings(); openSheet($('#setSheet')); };
addEventListener('themechange', invert);
addEventListener('langchange', () => { drawThemes(); syncSettings(); });
drawThemes();
syncSettings();

new ResizeObserver(debounce(() => {
  if (R?.view === 'text' && R.cur && (stage.clientWidth !== R.W || stage.clientHeight !== R.H)) relayout();
}, 120)).observe(stage);
