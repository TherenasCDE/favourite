import { esc } from './util.js';
import { joinLines } from './lang.js';

/** Определяем кодировку: старые русские книги часто в windows-1251, KOI8-R или DOS (866), европейские — в 1252 и 1250. */
export function decodeText(buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { /* не UTF-8 */ }
  let best = null, high = 0, latin = 0;
  for (const c of u.subarray(0, 60000)) { if (c >= 0x80) high++; else if ((c | 32) >= 97 && (c | 32) <= 122) latin++; }
  if (high < latin * 0.35) { // латиница с редкими буквами вроде ü, é, ł, ø
    for (const enc of ['windows-1252', 'windows-1250', 'iso-8859-2']) {
      const odd = new TextDecoder(enc).decode(u.subarray(0, 200000)).match(/[^\x00-\x7f]/g) || [];
      const fits = enc === 'windows-1252' ? /[äöüßàâæçéèêëîïôùûÿœøåóòáíúñ§°«»„“”‚‘’–—…·•\xa0©®€£½]/i : /[ąćęłńóśźżäöüßé§°«»„“”‚‘’–—…·•\xa0©®€]/i;
      const score = odd.reduce((n, c) => n + (fits.test(c) ? 1 : -3), 0);
      if (!best || score > best.score) best = { enc, score };
    }
    return new TextDecoder(best.enc).decode(u);
  }
  for (const enc of ['windows-1251', 'koi8-r', 'ibm866']) {
    const sample = new TextDecoder(enc).decode(u.subarray(0, 60000));
    const score = (sample.match(/[оеаинтсрвл]/g) || []).length - (sample.match(/[^\s\wа-яёіїєґ.,!?:;«»"'()–—…№\-]/gi) || []).length;
    if (!best || score > best.score) best = { enc, score };
  }
  return new TextDecoder(best.enc).decode(u);
}

export function parseText(buf, markdown) {
  const lines = decodeText(buf).replace(/\r\n?/g, '\n').replace(/\f/g, '\n\n').split('\n').map(l => l.replace(/\t/g, '    ').trimEnd());
  const full = lines.filter(l => l.trim());
  const long = full.map(l => l.length).sort((a, b) => a - b);
  const p90 = long[Math.floor(long.length * 0.9)] || 0;
  // Строки жёстко разбиты по ширине (≈50–100 символов) — склеиваем их в абзацы.
  const wrapped = p90 >= 45 && p90 <= 110 && full.filter(l => l.length > p90 * 0.75).length > full.length * 0.45;
  const indented = full.filter(l => /^\s{2,}\S/.test(l)).length > full.length * 0.05;

  const blocks = [];
  let cur = '';
  const flush = () => { if (cur) blocks.push({ k: 'p', h: esc(cur) }); cur = ''; };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { flush(); if (blocks.length && !markdown && !wrapped) blocks.at(-1).blank = 1; continue; }
    const h = markdown && t.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (h) { flush(); blocks.push({ k: 'h' + Math.min(3, h[1].length), h: esc(h[2]) }); continue; }
    if (markdown && /^([-*_])(\s*\1){2,}$/.test(t)) { flush(); if (blocks.length) blocks.at(-1).gap = 1; continue; }
    const li = markdown && t.match(/^(?:([-*+])|(\d+[.)]))\s+(.+)$/);
    if (li) { flush(); blocks.push({ k: 'li', m: li[2] || '•', l: 0, h: esc(li[3]) }); continue; }
    if (!wrapped && !markdown) { flush(); cur = t; continue; }
    if (cur && indented && /^\s{2,}/.test(line)) flush();
    else if (cur && !indented && /^[—–-]\s/.test(t)) flush();
    cur = cur ? joinLines(cur, t) : t;
  }
  flush();
  if (markdown) for (const b of blocks) b.h = b.h
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, c) => `<b>${a || c}</b>`)
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=[\s).,!?:;]|$)/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Если пустая строка стоит после каждого абзаца, это просто отступ, а не смена сцены.
  const blanks = blocks.filter(b => b.blank).length;
  for (const b of blocks) { if (b.blank && blanks < blocks.length * 0.3) b.gap = 1; delete b.blank; }
  return { blocks };
}
