// PDF → «живой» текст: строки собираются в абзацы, переносы склеиваются, колонтитулы убираются.
import { esc } from './util.js';
import { CHAPTER } from './structure.js';

let lib;
export async function pdfjs() {
  if (!lib) {
    lib = await import('../vendor/pdfjs/pdf.min.js');
    lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
  }
  return lib;
}

export async function openPdf(data) {
  const { getDocument } = await pdfjs();
  try {
    return await getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('PDF защищён паролем');
    throw new Error('PDF повреждён или не читается');
  }
}

const LOW = /^[a-zа-яёіїєґ]/;
// Верхние индексы до превращения в HTML помечены парой служебных символов
const noSup = t => t.replace(/\uE000.*?\uE001/g, '').trimEnd();
const toHtml = t => esc(t).replace(/\uE000/g, '<sup>').replace(/\uE001/g, '</sup>');
const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;

/** Фрагменты текста страницы → строки { t, x, r, y, s } (x — левый край, r — правый, s — кегль). */
function toLines(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (it.str === undefined) continue;
    const [a, b, , , x, y] = it.transform;
    if (Math.abs(b) > Math.abs(a) * 0.2) continue; // повёрнутый текст: водяные знаки, поля
    const s = Math.hypot(a, b) || it.height;
    const blank = !it.str.trim();
    if (blank && !cur) continue;
    const same = cur && Math.abs(y - cur.y) < Math.max(s, cur.s) * 0.55 && x > cur.r - Math.max(s, cur.s) * 1.5;
    if (!same) {
      if (blank) continue;
      cur = { t: '', x, r: x, y, s, w: 0 };
      lines.push(cur);
    }
    if (blank) { if (!cur.t.endsWith(' ')) cur.t += ' '; if (it.width) cur.r = Math.max(cur.r, x + it.width); continue; }
    if (cur.t && !cur.t.endsWith(' ') && !it.str.startsWith(' ') && x - cur.r > s * 0.16) cur.t += ' ';
    // Мелкие приподнятые цифры в строке — номер сноски
    const sup = cur.t && s < cur.s * 0.8 && y - cur.y > cur.s * 0.15 && /^\s*[\d*]{1,3}\s*$/.test(it.str);
    cur.t += sup ? '\uE000' + it.str.trim() + '\uE001' : it.str;
    cur.r = Math.max(cur.r, x + it.width);
    if (it.str.length > cur.w) { cur.w = it.str.length; cur.s = s; cur.y = y; }
  }
  for (const l of lines) l.t = l.t.replace(/\s+/g, ' ').trim();
  return lines.filter(l => l.t);
}

/** Ключ строки для поиска колонтитулов: без номера страницы по краям. */
const runKey = t => CHAPTER.test(t) ? t : t.replace(/^[\s\-–—.|]*\d+[\s\-–—.|]*|[\s\-–—.|]*\d+[\s\-–—.|]*$/g, '').toLowerCase();

function dropRunningHeads(pages) {
  const count = new Map(), edge = [];
  for (const p of pages) {
    const zone = p.lines.filter(l => l.y > p.h * 0.88 || l.y < p.h * 0.12);
    const top = zone.reduce((m, l) => Math.max(m, l.y), -1), bottom = zone.reduce((m, l) => Math.min(m, l.y), Infinity);
    const e = zone.filter(l => Math.abs(l.y - top) < 4 || Math.abs(l.y - bottom) < 4);
    edge.push(e);
    for (const k of new Set(e.map(l => runKey(l.t)))) if (k) count.set(k, (count.get(k) || 0) + 1);
  }
  pages.forEach((p, i) => {
    const bad = new Set(edge[i].filter(l => {
      if (/^[\s\-–—.|]*\d{1,4}[\s\-–—.|]*$/.test(l.t) || /^[ivxlc]{1,7}$/.test(l.t)) return true;
      return count.get(runKey(l.t)) >= 3 && l.t.length < 120;
    }));
    p.lines = p.lines.filter(l => !bad.has(l));
  });
}

function glue(a, b) {
  if (a.endsWith('\u00ad')) return a.slice(0, -1) + b;
  if (/[a-zа-яёіїєґ][-‐]$/i.test(a) && LOW.test(b)) {
    const keep = /(^|[\s(«"])(кое|кой|из|по|во|в)[-‐]$/i.test(a) || /^(то|либо|нибудь|таки|ка|де)(?![a-zа-яё])/.test(b);
    return (keep ? a : a.slice(0, -1)) + b;
  }
  return a + ' ' + b;
}

function toBlocks(pages) {
  const sizes = new Map();
  for (const p of pages) for (const l of p.lines) {
    const k = Math.round(l.s * 2) / 2;
    sizes.set(k, (sizes.get(k) || 0) + l.t.length);
  }
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  const gaps = [];
  for (const p of pages) for (let i = 1; i < p.lines.length; i++) {
    const g = p.lines[i - 1].y - p.lines[i].y;
    if (g > 0 && g < body * 3 && Math.abs(p.lines[i].s - body) < 1) gaps.push(g);
  }
  const lead = median(gaps) || body * 1.2;

  const blocks = [];
  let cur = null, prev = null, prevRight = 0;
  for (const p of pages) {
    let cut = p.lines.length; // сноски внизу страницы не должны разрывать абзац, идущий на следующую
    while (cut > 1 && p.lines[cut - 1].s < body * 0.9 && p.lines[cut - 1].y < p.h * 0.5) cut--;
    const foot = p.lines.splice(cut);
    const chapterish = p.lines.filter(l => CHAPTER.test(l.t)).length;
    const xs = new Map();
    for (const l of p.lines) { const k = Math.round(l.x); xs.set(k, (xs.get(k) || 0) + 1); }
    p.lines.forEach((l, i) => {
      const near = p.lines.filter(m => Math.abs(m.x - l.x) < p.w * 0.25 && Math.abs(m.s - l.s) < body * 0.15);
      const left = Math.min(...near.filter(m => xs.get(Math.round(m.x)) > 1).map(m => m.x), l.x);
      const right = Math.max(...near.map(m => m.r));
      const indent = l.x - left;
      const leaders = /\.{4,}|(\. ){4,}|…{2,}/.test(l.t);
      const big = l.s > body * 1.17 && l.t.length < 160 && /\p{L}|\d/u.test(l.t);
      const named = l.t.length < 90 && CHAPTER.test(l.t) && !leaders && chapterish < 3 && !(prev && /[,\-–]$/.test(prev.t) && cur?.k === 'p');
      const head = !leaders && (big || named) ? (l.s > body * 1.5 ? 'h1' : 'h2') : null;
      const y = prev && i > 0 ? prev.y - l.y : null;

      let fresh = !cur || !prev;
      if (!fresh && head) fresh = cur.k[0] !== 'h' || Math.abs(prev.s - l.s) > 0.6 || (y != null && y > l.s * 2.2) || named;
      else if (!fresh) {
        const short = prevRight - prev.r > Math.max(prev.s * 2.5, (prevRight - prev.left) * 0.08);
        const ended = /[.!?…:;»"”)]$/.test(noSup(prev.t));
        const lead0 = Math.max(lead, prev.s * 1.15);
        fresh = cur.k !== 'p'
          || Math.abs(prev.s - l.s) > Math.max(1, body * 0.12)
          || (indent > l.s * 0.7 && indent < p.w * 0.25 && !(prev.indent > l.s * 0.7 && Math.abs(prev.x - l.x) < 1.5 && !ended && !short))
          || (y != null && y > lead0 * 1.45)
          || (short && ended)
          || (short && prevRight - prev.r > (prevRight - prev.left) * 0.35 && !LOW.test(l.t))
          || /^[—–]\s/.test(l.t) && ended
          || /^[•▪●■◦]/.test(l.t)
          || leaders;
      }
      if (fresh) {
        if (cur && cur.k === 'p' && y != null && !head && y > lead * 2.1) cur.gap = 1;
        cur = { k: head || 'p', t: l.t, pg: p.n };
        const li = !head && l.t.match(/^([•▪●■◦])\s*(.+)$/);
        if (li) { cur.k = 'p'; cur.m = '•'; cur.t = li[2]; }
        const mid = (l.x + l.r) / 2, pmid = p.w / 2;
        if (head || (Math.abs(mid - pmid) < p.w * 0.03 && indent > l.s * 3)) cur.a = 'c';
        blocks.push(cur);
      } else cur.t = glue(cur.t, l.t);
      prev = l;
      l.left = left;
      l.indent = indent;
      prevRight = right;
    });
    let note = null;
    for (const l of foot) {
      if (!note || /^(\uE000|\d{1,3}[\s.)]|\*)/.test(l.t)) blocks.push(note = { k: 'p', t: l.t, pg: p.n, a: 'sm' });
      else note.t = glue(note.t, l.t);
    }
  }
  return blocks.map(({ t, m, ...b }) => m ? { ...b, k: 'li', m, l: 0, h: toHtml(t) } : { ...b, h: toHtml(t) });
}

async function readOutline(doc) {
  const out = [];
  const walk = async (items, l) => {
    for (const it of items || []) {
      try {
        let d = it.dest;
        if (typeof d === 'string') d = await doc.getDestination(d);
        const ref = d?.[0];
        const pg = ref && typeof ref === 'object' ? await doc.getPageIndex(ref) + 1 : Number.isInteger(ref) ? ref + 1 : null;
        if (pg && it.title?.trim()) out.push({ t: it.title.replace(/\s+/g, ' ').trim(), l, pg });
      } catch { /* битая ссылка в оглавлении */ }
      if (l < 3) await walk(it.items, l + 1);
    }
  };
  try { await walk(await doc.getOutline(), 0); } catch { /* оглавления нет */ }
  return out;
}

async function coverImage(doc) {
  const page = await doc.getPage(1), v1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 420 / v1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(viewport.width);
  c.height = Math.round(viewport.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
  const url = c.toDataURL('image/jpeg', 0.8);
  c.width = c.height = 0;
  return url;
}

export async function parsePdf(buf, onProgress) {
  const doc = await openPdf(new Uint8Array(buf.slice(0)));
  try {
    const pages = [];
    let chars = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 });
      const [x0, y0] = page.view;
      let items = [];
      try { items = (await page.getTextContent()).items; } catch { /* страница без читаемого текста */ }
      const lines = toLines(items);
      for (const l of lines) { l.x -= x0; l.r -= x0; l.y -= y0; chars += l.t.length; }
      pages.push({ n, w: vp.width, h: vp.height, lines });
      page.cleanup();
      onProgress?.(n, doc.numPages);
    }
    const scanned = chars / doc.numPages < 40;
    dropRunningHeads(pages);
    const blocks = scanned ? [] : toBlocks(pages);
    const outline = await readOutline(doc);
    let cover = null, info = {};
    try { cover = await coverImage(doc); } catch { /* останется нарисованная обложка */ }
    try { info = (await doc.getMetadata()).info || {}; } catch { /* нет метаданных */ }
    return { blocks, outline, cover, numPages: doc.numPages, scanned, ratios: pages.map(p => +(p.h / p.w).toFixed(4)), title: info.Title || '', author: info.Author || '' };
  } finally {
    doc.destroy();
  }
}
