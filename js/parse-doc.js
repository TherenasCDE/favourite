// Старые форматы Word: двоичный .doc (Word 97–2003) и .rtf. Берём текст и абзацы, без оформления.
import { esc } from './util.js';

function openCFB(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const ss = 1 << v.getUint16(30, true), mss = 1 << v.getUint16(32, true), cutoff = v.getUint32(56, true);
  const per = ss / 4, at = s => (s + 1) * ss;
  const FREE = 0xfffffffa;

  const difat = [];
  for (let i = 0; i < 109; i++) difat.push(v.getUint32(76 + i * 4, true));
  for (let s = v.getUint32(68, true), n = v.getUint32(72, true); n > 0 && s < FREE; n--) {
    for (let i = 0; i < per - 1; i++) difat.push(v.getUint32(at(s) + i * 4, true));
    s = v.getUint32(at(s) + (per - 1) * 4, true);
  }
  const fat = [];
  for (const s of difat) if (s < FREE) for (let i = 0; i < per; i++) fat.push(v.getUint32(at(s) + i * 4, true));

  const chain = (start, table) => {
    const r = [];
    for (let s = start; s < FREE && r.length <= table.length; s = table[s]) r.push(s);
    return r;
  };
  const join = (secs, size, src, off) => {
    const out = new Uint8Array(secs.length * size);
    secs.forEach((s, i) => out.set(src.subarray(off(s), off(s) + size), i * size));
    return out;
  };
  const big = start => join(chain(start, fat), ss, u8, at);

  const mf = big(v.getUint32(60, true)), mfv = new DataView(mf.buffer), minifat = [];
  for (let i = 0; i + 4 <= mf.length; i += 4) minifat.push(mfv.getUint32(i, true));

  const dir = big(v.getUint32(48, true)), dv = new DataView(dir.buffer), entries = new Map();
  let mini = new Uint8Array(0);
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nl = dv.getUint16(p + 64, true), type = dir[p + 66];
    if (!type || nl < 2) continue;
    const name = new TextDecoder('utf-16le').decode(dir.subarray(p, p + nl - 2));
    const e = { start: dv.getUint32(p + 116, true), size: dv.getUint32(p + 120, true) };
    if (type === 5) mini = big(e.start); else if (type === 2 && !entries.has(name)) entries.set(name, e);
  }
  return name => {
    const e = entries.get(name);
    if (!e) return null;
    const d = e.size < cutoff ? join(chain(e.start, minifat), mss, mini, s => s * mss) : big(e.start);
    return d.slice(0, e.size);
  };
}

export function parseDoc(buf) {
  const stream = openCFB(buf);
  const wd = stream('WordDocument');
  if (!wd) throw new Error('Это не документ Word');
  const v = new DataView(wd.buffer), flags = v.getUint16(0x0a, true);
  if (flags & 0x100) throw new Error('Документ защищён паролем');
  if (v.getUint16(2, true) < 0xc1) throw new Error('Слишком старый формат Word. Пересохраните файл как .docx');
  const table = stream(flags & 0x200 ? '1Table' : '0Table');
  if (!table) throw new Error('Файл .doc повреждён');

  const tv = new DataView(table.buffer), total = v.getUint32(0x4c, true);
  let p = v.getUint32(0x1a2, true);
  const end = p + v.getUint32(0x1a6, true);
  while (p < end && table[p] === 1) p += 3 + tv.getUint16(p + 1, true);
  if (table[p] !== 2) throw new Error('Файл .doc повреждён');
  const n = (tv.getUint32(p + 1, true) - 4) / 12;
  p += 5;
  let text = '';
  for (let i = 0; i < n; i++) {
    const a = tv.getUint32(p + i * 4, true), b = Math.min(tv.getUint32(p + i * 4 + 4, true), total);
    if (a >= b) continue;
    const fc = tv.getUint32(p + (n + 1) * 4 + i * 8 + 2, true), narrow = fc & 0x40000000;
    const off = narrow ? (fc & 0x3fffffff) / 2 : fc;
    text += narrow ? new TextDecoder('windows-1252').decode(wd.subarray(off, off + b - a))
      : new TextDecoder('utf-16le').decode(wd.subarray(off, off + (b - a) * 2));
  }

  // Поля: \x13 инструкция \x14 результат \x15 — оставляем только результат.
  let clean = '', stack = [];
  for (const ch of text) {
    if (ch === '\x13') stack.push(1);
    else if (ch === '\x14') { if (stack.length) stack[stack.length - 1] = 0; }
    else if (ch === '\x15') stack.pop();
    else if (!stack.includes(1)) clean += ch;
  }
  const blocks = [];
  for (const raw of clean.split(/[\r\x07\x0c]/)) {
    const t = raw.replace(/\x0b/g, '\n').replace(/\x1e/g, '\u2011').replace(/\x1f/g, '\u00ad').replace(/[\x00-\x08\x0e-\x1f]/g, '').replace(/\t/g, ' ').trim();
    if (t) blocks.push({ k: 'p', h: esc(t).replace(/\n/g, '<br>') });
    else if (blocks.length) blocks.at(-1).gap = 1;
  }
  return { blocks };
}

// Набор 0 («обычный») не указываем: в русских файлах им часто помечают и кириллицу, тогда верна кодировка документа
const CHARSET = { 204: 1251, 238: 1250, 161: 1253, 162: 1254, 186: 1257, 128: 932, 134: 936 };
const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'generator', 'themedata', 'datastore', 'fldinst', 'xe', 'tc', 'nonshppict', 'latentstyles', 'rsidtbl']);
const CHARS = { emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', tab: ' ', emspace: ' ', enspace: ' ', '~': '\u00a0', _: '\u2011', '-': '\u00ad' };

export function parseRtf(buf) {
  // Побайтно: символы 0x80–0xFF получают коды F780–F7FF, младший байт исходный; кодировку применяем сами
  const s = new TextDecoder('x-user-defined').decode(buf);
  const page = +(s.match(/\\ansicpg(\d+)/)?.[1] || 1252);
  const fonts = {};
  const ft = s.slice(s.indexOf('{\\fonttbl'), s.indexOf('{\\fonttbl') + 200000);
  for (const m of ft.matchAll(/\\f(\d+)\\[^;{}]*?\\fcharset(\d+)/g)) fonts[m[1]] ??= CHARSET[m[2]];

  const decoders = {};
  const decode = (bytes, cp) => {
    const name = cp === 932 ? 'shift_jis' : cp === 936 ? 'gbk' : 'windows-' + cp;
    try { decoders[name] ??= new TextDecoder(name); } catch { decoders[name] = new TextDecoder('windows-1252'); }
    return decoders[name].decode(new Uint8Array(bytes));
  };

  const raw = t => decode([...t.replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))].map(c => c.charCodeAt(0) & 0xff), page);
  const info = k => raw(s.slice(0, 20000).match(new RegExp(`\\{\\\\${k} ([^{}]*)\\}`))?.[1] || '').trim();

  const heads = {}; // номер стиля → уровень заголовка
  const from = s.indexOf('{\\stylesheet');
  if (from >= 0) for (const m of s.slice(from, from + 200000).matchAll(/\{\\s(\d+)[^{}]*?\sheading (\d);\}/gi)) heads[m[1]] ??= Math.min(3, +m[2]);

  const blocks = [], notes = {};
  let html = '', bytes = [], fmtOpen = '', skipChars = 0, outer = null;
  let st = { skip: false, uc: 1, f: null, b: false, i: false, a: '', head: 0 };
  const stack = [];
  const flush = () => { if (bytes.length) { const t = decode(bytes, fonts[st.f] || page); bytes = []; put(t); } };
  const put = t => {
    if (st.skip) return;
    const f = (st.b ? 'b' : '') + (st.i ? 'i' : '');
    if (f !== fmtOpen) { html += [...fmtOpen].reverse().map(x => `</${x}>`).join('') + [...f].map(x => `<${x}>`).join(''); fmtOpen = f; }
    html += esc(t);
  };
  const para = () => {
    html += [...fmtOpen].reverse().map(x => `</${x}>`).join('');
    fmtOpen = '';
    if (outer) { html += '<br>'; return; }
    if (html.replace(/<[^>]*>/g, '').trim()) blocks.push({ k: st.head ? 'h' + st.head : 'p', h: html.trim(), ...(st.a && { a: st.a }) });
    else if (blocks.length) blocks.at(-1).gap = 1;
    html = '';
  };

  // Сноска: в тексте остаётся звёздочка, содержимое собирается отдельно
  const noteStart = () => {
    const id = 'r' + (Object.keys(notes).length + 1);
    notes[id] = '';
    outer = { id, depth: stack.length, fmtOpen, html: html + `<a class="fn" data-n="${id}">*</a>` };
    html = fmtOpen = '';
    st.b = st.i = false;
  };
  const noteEnd = () => {
    para();
    notes[outer.id] = '<p>' + html.replace(/^(\s|<br>)+|(\s|<br>)+$/g, '') + '</p>';
    ({ html, fmtOpen } = outer);
    outer = null;
  };

  const re = /\\'([0-9a-fA-F]{2})|\\([a-zA-Z]+)(-?\d+)? ?|\\([^a-zA-Z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/g;
  for (let m; (m = re.exec(s));) {
    const [, hex, word, num, sym, brace, txt] = m;
    if (hex) { if (skipChars) skipChars--; else if (!st.skip) bytes.push(parseInt(hex, 16)); continue; }
    if (txt) {
      const cut = Math.min(skipChars, txt.length);
      skipChars -= cut;
      if (!st.skip) for (let i = cut; i < txt.length; i++) bytes.push(txt.charCodeAt(i) & 0xff);
      continue;
    }
    if (word === 'u' && num) { // суррогатные пары приходят двумя \u подряд — склеиваются сами
      flush();
      put(String.fromCharCode(+num & 0xffff));
      skipChars = st.uc;
      continue;
    }
    flush();
    if (brace === '{') { stack.push(st); st = { ...st }; skipChars = 0; }
    else if (brace === '}') {
      if (outer && stack.length === outer.depth) noteEnd();
      st = stack.pop() || st;
      skipChars = 0;
    }
    else if (sym === '*') st.skip = true;
    else if (sym && '\\{}'.includes(sym)) put(sym);
    else if (sym && CHARS[sym]) put(CHARS[sym]);
    else if (sym === '\n' || sym === '\r') para();
    else if (word) {
      if (SKIP.has(word)) st.skip = true;
      else if (word === 'bin') re.lastIndex += +num || 0;
      else if (st.skip) continue;
      else if (word === 'par' || word === 'sect' || word === 'page' || word === 'row') para();
      else if (word === 'cell') put(' ');
      else if (word === 'line') html += '<br>';
      else if (word === 'footnote') { if (!outer) noteStart(); }
      else if (word === 'pard') { st.a = ''; st.head = 0; }
      else if (word === 'qc') st.a = 'c';
      else if (word === 'qr') st.a = 'r';
      else if (word === 'ql' || word === 'qj') st.a = '';
      else if (word === 's') st.head = heads[num] || 0;
      else if (word === 'outlinelevel') st.head = +num < 9 ? Math.min(3, +num + 1) : 0;
      else if (word === 'plain') st.b = st.i = false;
      else if (word === 'b') st.b = num !== '0';
      else if (word === 'i') st.i = num !== '0';
      else if (word === 'f') st.f = num;
      else if (word === 'uc') st.uc = +num;
      else if (CHARS[word]) put(CHARS[word]);
    }
  }
  flush();
  if (outer) noteEnd();
  para();
  return { blocks, notes, title: info('title'), author: info('author') };
}
