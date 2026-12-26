// Цитаты: выделение цветом, заметка к месту, общий список книги.
// Хранятся в состоянии книги: { b, o } — начало, { e, eo } — конец (номер блока и символ в нём).
import { $, $$, el, plain, toast, openSheet } from './util.js';
import { tr } from './i18n.js';
import { setState, settings, saveSettings } from './db.js';

const COLORS = 4;
const at = (b, o) => b * 1e7 + o;
let api, pending = null, editing = null, hideTimer;

const all = () => (api.R.state.quotes ||= []);
const store = () => setState(api.R.meta.id, api.R.state);

/** Точка выделения → { b, o } */
function posOf(node, offset) {
  const block = (node.nodeType === 1 ? node : node.parentElement)?.closest('[data-b]');
  if (!block) return null;
  const r = document.createRange();
  r.selectNodeContents(block);
  r.setEnd(node, offset);
  return { b: +block.dataset.b, o: r.toString().length };
}

function readSelection() {
  const s = getSelection();
  if (!api.R?.cur || s.isCollapsed || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!$('#stage').contains(r.commonAncestorContainer)) return null;
  const a = posOf(r.startContainer, r.startOffset), z = posOf(r.endContainer, r.endOffset);
  if (!a || !z || at(a.b, a.o) >= at(z.b, z.o)) return null;
  const sec = api.R.c.sections[api.R.cur.s]; // соседние главы тоже есть на странице, но цитата живёт в одной
  if (z.b >= sec.to) { z.b = sec.to - 1; z.o = plain(api.R.c.blocks[z.b].h).length; }
  if (a.b < sec.from) { a.b = sec.from; a.o = 0; }
  const text = textOf({ b: a.b, o: a.o, e: z.b, eo: z.o });
  return text.trim() ? { b: a.b, o: a.o, e: z.b, eo: z.o } : null;
}

function textOf(q) {
  const out = [];
  for (let i = q.b; i <= q.e; i++) {
    const t = plain(api.R.c.blocks[i].h);
    out.push(t.slice(i === q.b ? q.o : 0, i === q.e ? q.eo : undefined));
  }
  return out.join('\n').replace(/\u00ad/g, '').trim();
}

function add(sel, color) {
  // Пересечение со старой цитатой расширяет её, а не создаёт вторую поверх
  const hit = all().filter(q => at(q.b, q.o) <= at(sel.e, sel.eo) && at(q.e, q.eo) >= at(sel.b, sel.o));
  for (const q of hit) {
    if (at(q.b, q.o) < at(sel.b, sel.o)) { sel.b = q.b; sel.o = q.o; }
    if (at(q.e, q.eo) > at(sel.e, sel.eo)) { sel.e = q.e; sel.eo = q.eo; }
  }
  const ch = api.chapterAt({ b: sel.b });
  const q = {
    ...sel, color, note: hit.map(h => h.note).filter(Boolean).join('\n'), text: textOf(sel),
    ch: ch >= 0 ? api.R.c.toc[ch].t : '', pct: api.pctAt(sel), pg: api.R.c.blocks[sel.b].pg, at: Date.now(),
  };
  api.R.state.quotes = all().filter(x => !hit.includes(x)).concat(q);
  store();
  paint();
  return q;
}

/** Закрасить цитаты в загруженных главах. */
export function paint() {
  if (!CSS.highlights || typeof Highlight === 'undefined') return;
  for (let c = 1; c <= COLORS; c++) {
    const ranges = api.R?.cur ? all().filter(q => q.color === c).map(q => api.rangeFor(q)).filter(Boolean) : [];
    if (ranges.length) CSS.highlights.set('q' + c, new Highlight(...ranges)); else CSS.highlights.delete('q' + c);
  }
}

/** Цитата под пальцем, если есть. */
export function hit(x, y) {
  return all().find(q => {
    const r = api.R.cur && api.rangeFor(q);
    return r && [...r.getClientRects()].some(c => x >= c.left - 2 && x <= c.right + 2 && y >= c.top - 3 && y <= c.bottom + 3);
  });
}

export function edit(q) {
  editing = q;
  $('#quoteText').textContent = q.text;
  $('#quoteText').dataset.c = q.color;
  $('#quoteNote').value = q.note || '';
  for (const b of $$('#quoteColors button')) b.setAttribute('aria-checked', +b.dataset.c === q.color);
  $('#quoteShare').hidden = !navigator.share;
  openSheet($('#quoteSheet'));
}

const cite = q => `«${q.text}»${q.note ? `\n${q.note}` : ''}`;
const source = () => [api.R.meta.author, api.R.meta.title].filter(Boolean).join('. ');

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(tr('Скопировано')); } catch { toast(tr('Не удалось скопировать')); }
}
const share = text => navigator.share({ text }).catch(() => { /* пользователь закрыл меню */ });

export function fill(list, go) {
  const quotes = [...all()].sort((x, y) => at(x.b, x.o) - at(y.b, y.o));
  if (!quotes.length) {
    list.append(el('p', 'empty-note', tr(api.R.meta.scanned ? 'Это скан: текста в нём нет, поэтому выделять нечего.' : 'Цитат пока нет. Нажмите на слово и удерживайте, выделите нужное и выберите цвет.')));
    return;
  }
  for (const q of quotes) {
    const row = el('div', 'mk-row'), b = el('button', 'q-row'), s = el('span', '', q.text.length > 260 ? q.text.slice(0, 260).trimEnd() + '…' : q.text), e = el('button', 'mk-del');
    b.dataset.c = q.color;
    if (q.note) s.append(el('em', '', q.note));
    if (q.ch) s.append(el('small', '', q.ch));
    b.append(s, el('span', 'n', api.percent(q.pct)));
    b.onclick = () => go(q);
    e.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-pen"/></svg>';
    e.setAttribute('aria-label', tr('Изменить цитату'));
    e.onclick = () => { $('#tocSheet').close(); edit(q); };
    row.append(b, e);
    list.append(row);
  }
  const out = el('button', 'btn', tr(navigator.share ? 'Поделиться всеми цитатами' : 'Скопировать все цитаты'));
  out.onclick = () => {
    const text = source() + '\n\n' + quotes.map(cite).join('\n\n');
    navigator.share ? share(text) : copy(text);
  };
  list.append(out);
}

function hideBar() { pending = null; $('#selBar').hidden = true; }

export function init(a) {
  api = a;
  const bar = $('#selBar');
  document.addEventListener('selectionchange', () => {
    if (!api.R) return;
    clearTimeout(hideTimer);
    const s = readSelection();
    if (s) { pending = s; bar.hidden = false; } else hideTimer = setTimeout(hideBar, 220); // касание панели тоже снимает выделение
  });
  bar.addEventListener('pointerdown', e => e.preventDefault());
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'), sel = pending;
    if (!b || !sel) return;
    clearTimeout(hideTimer);
    hideBar();
    getSelection().removeAllRanges();
    if (b.dataset.c) { saveSettings({ ink: +b.dataset.c }); add(sel, +b.dataset.c); }
    else if (b.id === 'selNote') { edit(add(sel, settings.ink)); $('#quoteNote').focus(); }
    else if (b.id === 'selSay') api.say({ b: sel.b, o: sel.o });
  });
  $('#quoteColors').onclick = e => {
    const c = +e.target.dataset.c;
    if (!c || !editing) return;
    editing.color = c;
    saveSettings({ ink: c });
    store();
    paint();
    edit(editing);
  };
  $('#quoteNote').addEventListener('input', e => { if (editing) { editing.note = e.target.value.trim(); store(); } });
  $('#quoteCopy').onclick = () => copy(cite(editing));
  $('#quoteShare').onclick = () => share(`${cite(editing)}\n\n${source()}`);
  $('#quoteDelete').onclick = () => {
    api.R.state.quotes = all().filter(q => q !== editing);
    store();
    paint();
    $('#quoteSheet').close();
    toast(tr('Цитата удалена'));
  };
  $('#quoteSheet').addEventListener('close', () => { editing = null; });
}
export const reset = hideBar;
