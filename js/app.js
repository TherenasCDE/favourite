import { $, el, icon, toast, openSheet } from './util.js';
import { tr, pages, lang, setLang, LANGS } from './i18n.js';
import { listBooks, putMeta, removeBook, getState, setState, settings, saveSettings } from './db.js';
import { applyTheme } from './theme.js';
import { openReader } from './reader.js';
import { importFile } from './importer.js';
import { BOOK_LANGS } from './lang.js';

const CLOTH = ['#1F4A3D', '#5B2A35', '#24405E', '#6A4920', '#433C61', '#2B5560'];
const SORTS = { recent: 'Сначала недавние', title: 'По названию', author: 'По автору', added: 'По дате добавления' };
let books = [], query = '';

/* ═════════ Библиотека ═════════ */

const hash = s => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);

function cover(b, st) {
  const c = el('span', 'cover');
  if (b.cover) {
    const i = el('img');
    i.src = b.cover;
    i.alt = '';
    c.append(i);
  } else {
    c.style.setProperty('--c', CLOTH[hash(b.title) % CLOTH.length]);
    const t = el('span', 'cover-text');
    t.append(el('b', '', b.title));
    if (b.author) t.append(el('span', '', b.author));
    c.append(t);
  }
  if (st.opened) {
    const r = el('i', 'ribbon');
    r.style.setProperty('--p', st.pct);
    c.append(r);
  }
  return c;
}

const progress = st => !st.opened ? tr('Не начата') : st.pct >= 1 ? tr('Прочитана') : `${Math.floor(st.pct * 100)}%`;

function render() {
  const rows = books.map(b => ({ b, st: getState(b.id) }));
  const byTitle = (x, y) => x.b.title.localeCompare(y.b.title, 'ru', { numeric: true });
  rows.sort({
    recent: (x, y) => (y.st.opened || y.b.added) - (x.st.opened || x.b.added),
    title: byTitle,
    author: (x, y) => (x.b.author || '\uffff').localeCompare(y.b.author || '\uffff', 'ru') || byTitle(x, y),
    added: (x, y) => y.b.added - x.b.added,
  }[settings.sort]);

  $('#empty').hidden = books.length > 0;
  $('#sortBtn').hidden = books.length < 2;
  $('#libSearch').hidden = books.length < 6;

  const now = rows.filter(r => r.st.opened && r.st.pct < 1).sort((x, y) => y.st.opened - x.st.opened)[0];
  const hero = $('#hero');
  hero.replaceChildren();
  if (now && !query) {
    const h = el('button', 'hero'), info = el('span', 'hero-info');
    info.append(el('h2', '', now.b.title));
    if (now.b.author) info.append(el('span', 'muted', now.b.author));
    info.append(el('span', 'muted', tr('Прочитано {p}', { p: progress(now.st) })), el('span', 'btn primary', tr('Читать дальше')));
    h.append(cover(now.b, now.st), info);
    h.onclick = () => open(now.b);
    hero.append(h);
  }

  const q = query.toLowerCase();
  const shown = rows.filter(({ b }) => !q || (b.title + ' ' + b.author).toLowerCase().includes(q));
  $('#grid').replaceChildren(...shown.map(({ b, st }) => {
    const d = el('div', 'book'), o = el('button', 'book-open'), m = el('button', 'ib book-more');
    o.append(cover(b, st), el('span', 'book-t', b.title), el('span', 'book-p', progress(st)));
    o.onclick = () => open(b);
    m.innerHTML = icon('more');
    m.setAttribute('aria-label', tr('Действия: {t}', { t: b.title }));
    m.onclick = () => bookSheet(b);
    d.append(o, m);
    return d;
  }));
  if (q && !shown.length) $('#grid').append(el('p', 'none', tr('Такой книги нет в библиотеке')));
}

async function open(b) {
  try { await openReader(b, render); } catch (e) {
    console.error(e);
    saveSettings({ last: null });
    toast(tr('Не удалось открыть книгу.') + ' ' + tr(e.message || ''));
  }
}

$('#libSearch input').addEventListener('input', e => { query = e.target.value.trim(); render(); });

/** Шторка с выбором одного варианта из списка. */
function choose(sheet, options, current, pick) {
  $('.list', sheet).replaceChildren(...Object.entries(options).map(([k, name]) => {
    const b = el('button');
    b.append(el('span', '', name));
    if (k === current) b.setAttribute('aria-current', 'true');
    b.onclick = () => { sheet.close(); pick(k); };
    return b;
  }));
  openSheet(sheet);
}
$('#sortBtn').onclick = () => {
  const names = Object.fromEntries(Object.entries(SORTS).map(([k, v]) => [k, tr(v)]));
  choose($('#sortSheet'), names, settings.sort, k => { saveSettings({ sort: k }); render(); });
};
$('#langBtn').onclick = () => choose($('#langSheet'), LANGS, lang(), setLang);
addEventListener('langchange', render);

/* ═════════ Карточка книги ═════════ */

let editing = null;
function bookSheet(b) {
  editing = b;
  const f = $('#bookForm'), del = $('#bookDelete');
  f.title.value = b.title;
  f.author.value = b.author || '';
  f.elements.lang.replaceChildren(new Option(tr('Определять автоматически'), ''), ...Object.entries(BOOK_LANGS).map(([k, n]) => new Option(n, k)));
  f.elements.lang.value = b.lang || '';
  $('#bookLang').hidden = b.scanned;
  const mb = b.size / 1048576;
  $('#bookInfo').textContent = [b.format, mb >= 0.1 ? tr('{n} МБ', { n: mb.toLocaleString(lang(), { maximumFractionDigits: 1 }) }) : tr('{n} КБ', { n: Math.ceil(b.size / 1024) }),
    b.pages && pages(b.pages), b.scanned && tr('скан без текстового слоя')].filter(Boolean).join(' · ');
  del.classList.remove('sure');
  del.textContent = tr('Удалить книгу');
  $('#bookReset').hidden = !getState(b.id).opened;
  openSheet($('#bookSheet'));
}
$('#bookForm').onsubmit = async e => {
  e.preventDefault();
  editing.title = e.target.title.value.trim() || editing.title;
  editing.author = e.target.author.value.trim();
  editing.lang = e.target.elements.lang.value || null;
  await putMeta(editing);
  $('#bookSheet').close();
  render();
};
$('#bookReset').onclick = () => {
  setState(editing.id, { ...getState(editing.id), pos: null, pct: 0 });
  $('#bookSheet').close();
  render();
  toast(tr('Книга откроется с первой страницы'));
};
$('#bookDelete').onclick = async e => {
  if (!e.target.classList.contains('sure')) {
    e.target.classList.add('sure');
    e.target.textContent = tr('Нажмите ещё раз, чтобы удалить');
    return;
  }
  await removeBook(editing.id);
  books = books.filter(b => b !== editing);
  $('#bookSheet').close();
  render();
  toast(tr('Книга удалена'));
};

/* ═════════ Добавление ═════════ */

async function addFiles(files) {
  const errors = [];
  let added = [], dup = null;
  $('#busy').hidden = false;
  navigator.storage?.persist?.().catch(() => {});
  for (const [i, f] of files.entries()) {
    $('#busyTitle').textContent = f.name;
    const many = files.length > 1 ? tr('Файл {i} из {n}.', { i: i + 1, n: files.length }) + ' ' : '';
    $('#busySub').textContent = many + tr('Открываю файл');
    $('#busyBar').value = 0;
    await new Promise(r => setTimeout(r, 30)); // дать экрану обновиться
    try {
      const r = await importFile(f, books, p => {
        $('#busyBar').value = p;
        $('#busySub').textContent = many + tr('Готово {p}%', { p: Math.floor(p * 100) });
      });
      if (r.dup) dup = r.dup;
      else { books = books.filter(b => b.id !== r.meta.id).concat(r.meta); added.push(r.meta); }
    } catch (e) {
      console.error(f.name, e);
      const full = e?.name === 'QuotaExceededError';
      errors.push(`${f.name}: ${tr(full ? 'не хватает места на телефоне' : e.message || 'не удалось прочитать')}`);
    }
  }
  $('#busy').hidden = true;
  render();
  if (errors.length) toast(errors.length === 1 ? errors[0] : `${tr('Не добавлено файлов: {n}.', { n: errors.length })} ${errors[0]}`, 7000);
  else if (files.length === 1) open(added[0] || dup); // одну книгу сразу открываем
  else if (added.length) toast(tr('Добавлено книг: {n}', { n: added.length }));
  else toast(tr('Эти книги уже в библиотеке'));
}
$('#file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f.length && $('#reader').hidden) addFiles(f); });

/* ═════════ Запуск ═════════ */

const iOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (iOS && !navigator.standalone && !localStorage.getItem('hint')) $('#installHint').hidden = false;
$('#hintClose').onclick = () => { localStorage.setItem('hint', '1'); $('#installHint').hidden = true; };

applyTheme(false);
try {
  books = await listBooks();
  render();
  const last = books.find(b => b.id === settings.last); // iOS выгрузила приложение — возвращаемся на ту же страницу
  if (last) await open(last);
} catch (e) {
  console.error(e);
  render();
  toast(tr('Память браузера недоступна. Отключите режим «Частный доступ».'), 8000);
}

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || location.search.includes('sw'))) navigator.serviceWorker.register('sw.js');
