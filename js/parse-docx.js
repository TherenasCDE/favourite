import { openZip } from './zip.js';
import { esc, plain } from './util.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };

// Обращаемся к узлам по localName: префиксы пространств имён в разных редакторах отличаются.
const kids = (n, name) => n ? [...n.children].filter(c => c.localName === name) : [];
const kid = (n, name) => n ? [...n.children].find(c => c.localName === name) : undefined;
const attr = (n, name) => {
  if (!n) return null;
  for (const a of n.attributes) if (a.localName === name) return a.value;
  return null;
};
const val = n => attr(n, 'val');
const isOn = n => !!n && !['0', 'false', 'none', 'off'].includes(val(n));

function roman(n) {
  let r = '';
  for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']])
    while (n >= v) { r += s; n -= v; }
  return r;
}
const RU = 'абвгдежзиклмнопрстуфхцчшщэюя';
function numText(n, fmt) {
  switch (fmt) {
    case 'lowerLetter': return String.fromCharCode(97 + (n - 1) % 26);
    case 'upperLetter': return String.fromCharCode(65 + (n - 1) % 26);
    case 'russianLower': return RU[(n - 1) % RU.length];
    case 'russianUpper': return RU[(n - 1) % RU.length].toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    default: return String(n);
  }
}

async function readRels(zip, path) {
  const m = new Map(), d = await zip.xml(path);
  if (d) for (const r of d.documentElement.children) m.set(r.getAttribute('Id'), { target: r.getAttribute('Target') || '', ext: r.getAttribute('TargetMode') === 'External' });
  return m;
}

function readStyles(doc) {
  const raw = new Map();
  let def = null;
  if (doc) for (const s of kids(doc.documentElement, 'style')) {
    const id = attr(s, 'styleId'), pPr = kid(s, 'pPr'), rPr = kid(s, 'rPr');
    raw.set(id, {
      name: (val(kid(s, 'name')) || '').toLowerCase(), based: val(kid(s, 'basedOn')),
      lvl: val(kid(pPr, 'outlineLvl')), jc: val(kid(pPr, 'jc')), num: kid(pPr, 'numPr'),
      b: kid(rPr, 'b') && isOn(kid(rPr, 'b')), i: kid(rPr, 'i') && isOn(kid(rPr, 'i')),
    });
    if (attr(s, 'type') === 'paragraph' && attr(s, 'default') === '1') def = id;
  }
  const cache = new Map();
  const get = (id, depth = 0) => {
    if (!id || !raw.has(id) || depth > 12) return {};
    if (cache.has(id)) return cache.get(id);
    const s = raw.get(id), p = get(s.based, depth + 1);
    const h = s.name.match(/^(?:heading|заголовок)\s*(\d)$/);
    const r = {
      name: s.name, jc: s.jc ?? p.jc, num: s.num ?? p.num, b: s.b ?? p.b, i: s.i ?? p.i,
      head: s.name === 'title' || s.name === 'название' ? 1 : h ? +h[1] : s.lvl != null ? (+s.lvl < 9 ? +s.lvl + 1 : 0) : p.head,
      toc: /^(toc|оглавление)\s*\d/.test(s.name) || p.toc,
    };
    cache.set(id, r);
    return r;
  };
  return id => get(id || def);
}

function readNumbering(doc) {
  const abs = new Map(), nums = new Map();
  if (doc) {
    for (const a of kids(doc.documentElement, 'abstractNum')) {
      const lv = {};
      for (const l of kids(a, 'lvl')) lv[attr(l, 'ilvl')] = {
        start: +(val(kid(l, 'start')) ?? 1), fmt: val(kid(l, 'numFmt')) || 'decimal', text: val(kid(l, 'lvlText')) ?? '',
      };
      abs.set(attr(a, 'abstractNumId'), lv);
    }
    for (const n of kids(doc.documentElement, 'num')) nums.set(attr(n, 'numId'), val(kid(n, 'abstractNumId')));
  }
  const counters = new Map();
  return numPr => {
    const id = val(kid(numPr, 'numId')), lvl = +(val(kid(numPr, 'ilvl')) ?? 0);
    if (!id || id === '0') return null;
    const aid = nums.get(id), levels = abs.get(aid), L = levels?.[lvl];
    if (!L) return null;
    if (L.fmt === 'bullet') return { mark: '•', lvl };
    if (L.fmt === 'none') return null;
    const c = counters.get(aid) || counters.set(aid, []).get(aid);
    c[lvl] = (c[lvl] ?? L.start - 1) + 1;
    c.length = lvl + 1;
    const mark = L.text.replace(/%(\d)/g, (_, d) => {
      const k = d - 1;
      return numText(c[k] ?? levels[k]?.start ?? 1, levels[k]?.fmt);
    });
    return { mark, lvl };
  };
}

export async function parseDocx(buf) {
  const zip = openZip(buf);
  const root = await readRels(zip, '_rels/.rels');
  let main = 'word/document.xml';
  if (!zip.has(main)) main = [...root.values()].map(r => r.target.replace(/^\//, '')).find(t => /document\d*\.xml$/.test(t));
  const doc = main && await zip.xml(main);
  if (!doc) throw new Error('Внутри файла нет документа Word');
  const dir = main.slice(0, main.lastIndexOf('/') + 1), file = main.slice(dir.length);

  const rels = await readRels(zip, `${dir}_rels/${file}.rels`);
  const style = readStyles(await zip.xml(dir + 'styles.xml'));
  const number = readNumbering(await zip.xml(dir + 'numbering.xml'));
  const images = [], imgIndex = new Map(), notes = {};
  const imgJobs = [];

  function image(rid) {
    const r = rels.get(rid);
    if (!r || r.ext) return null;
    const path = r.target.startsWith('/') ? r.target.slice(1) : new URL(r.target, 'http://x/' + dir).pathname.slice(1);
    const type = MIME[path.split('.').pop().toLowerCase()];
    if (!type || !zip.has(decodeURIComponent(path))) return null;
    if (!imgIndex.has(path)) {
      const i = images.length;
      imgIndex.set(path, i);
      images.push(null);
      imgJobs.push(zip.bytes(decodeURIComponent(path)).then(b => { images[i] = { type, data: b.slice().buffer }; }));
    }
    return imgIndex.get(path);
  }

  /** Содержимое абзаца → { h: html, imgs, extra: вложенные абзацы из надписей, bold: весь текст жирный } */
  function inline(p, st) {
    const out = { h: '', imgs: [], extra: [], bold: true };
    let open = '';
    const push = (txt, fmt) => {
      if (fmt !== open) {
        out.h += [...open].reverse().map(t => `</${TAG[t]}>`).join('') + [...fmt].map(t => `<${TAG[t]}>`).join('');
        open = fmt;
      }
      out.h += txt;
    };
    const run = r => {
      const pr = kid(r, 'rPr');
      if (isOn(kid(pr, 'vanish'))) return;
      const rs = style0(val(kid(pr, 'rStyle')));
      const on = (tag, inh) => kid(pr, tag) ? isOn(kid(pr, tag)) : !!inh;
      const va = val(kid(pr, 'vertAlign'));
      const bold = on('b', rs.b ?? st.b);
      const fmt = (bold && !st.head ? 'b' : '') + (on('i', rs.i ?? st.i) ? 'i' : '') + (on('u') ? 'u' : '') +
        (on('strike') ? 's' : '') + (va === 'superscript' ? '^' : va === 'subscript' ? '_' : '');
      const caps = isOn(kid(pr, 'caps'));
      for (const c of r.children) switch (c.localName) {
        case 't': {
          let t = c.textContent;
          if (caps) t = t.toUpperCase();
          if (t.trim() && !bold) out.bold = false;
          push(esc(t), fmt);
          break;
        }
        case 'tab': case 'ptab': push(' ', fmt); break;
        case 'br': if (!attr(c, 'type')) push('<br>', fmt); break;
        case 'cr': push('<br>', fmt); break;
        case 'noBreakHyphen': push('\u2011', fmt); break;
        case 'softHyphen': push('\u00ad', fmt); break;
        case 'sym': {
          const code = parseInt(attr(c, 'char'), 16);
          push(code >= 0xf000 ? '•' : esc(String.fromCharCode(code || 32)), fmt);
          break;
        }
        case 'footnoteReference': push(`<a class="fn" data-n="f${esc(attr(c, 'id'))}">*</a>`, ''); break;
        case 'endnoteReference': push(`<a class="fn" data-n="e${esc(attr(c, 'id'))}">*</a>`, ''); break;
        case 'drawing': case 'pict': case 'object': media(c); break;
        case 'AlternateContent': media(kid(c, 'Choice') || kid(c, 'Fallback')); break;
      }
    };
    const media = n => {
      if (!n) return;
      const box = [...n.getElementsByTagName('*')].filter(x => x.localName === 'txbxContent')[0];
      if (box) out.extra.push(box);
      for (const x of n.getElementsByTagName('*')) {
        const id = x.localName === 'blip' ? attr(x, 'embed') : x.localName === 'imagedata' ? attr(x, 'id') : null;
        const i = id && image(id);
        if (i != null && i !== '') out.imgs.push(i);
      }
    };
    const walk = n => {
      for (const c of n.children) switch (c.localName) {
        case 'r': run(c); break;

        case 'hyperlink': case 'ins': case 'smartTag': case 'sdtContent': case 'fldSimple': case 'moveTo': case 'dir': case 'bdo': walk(c); break;
        case 'sdt': walk(kid(c, 'sdtContent') || c); break;
        case 'oMath': case 'oMathPara': push(esc(c.textContent), ''); break;
      }
    };
    walk(p);
    push('', '');
    return out;
  }
  const TAG = { b: 'b', i: 'i', u: 'u', s: 's', '^': 'sup', _: 'sub' };
  const style0 = id => id ? style(id) : {};

  function paragraph(p, blocks) {
    const pPr = kid(p, 'pPr'), st = style(val(kid(pPr, 'pStyle')));
    if (st.toc) return;
    const own = val(kid(pPr, 'outlineLvl'));
    const head = own != null ? (+own < 9 ? +own + 1 : 0) : st.head || 0;
    const c = inline(p, { ...st, head });
    const text = plain(c.h).trim();
    if (text) {
      const num = kid(pPr, 'numPr') || st.num, n = num && number(num);
      const jc = val(kid(pPr, 'jc')) ?? st.jc;
      const b = { k: head ? 'h' + Math.min(head, 3) : 'p', h: c.h.trim() };
      if (jc === 'center') b.a = 'c'; else if (jc === 'right' || jc === 'end') b.a = 'r';
      if (n && head) b.h = esc(n.mark ? n.mark + ' ' : '') + b.h;
      else if (n) { b.k = 'li'; b.m = n.mark; b.l = n.lvl; }
      if (!head && c.bold && text.length <= 80) b.bold = 1;
      blocks.push(b);
    } else if (!c.imgs.length && blocks.length && !c.extra.length) {
      blocks.at(-1).gap = 1; // пустая строка в Word обычно означает смену сцены
    }
    for (const i of c.imgs) blocks.push({ k: 'img', i, h: '' });
    for (const x of c.extra) body(x, blocks);
  }

  function table(t, blocks) {
    const rows = kids(t, 'tr').map(r => kids(r, 'tc'));
    if (rows.length && rows.every(r => r.length === 1)) { // таблица-рамка вокруг обычного текста
      for (const [c] of rows) body(c, blocks);
      return;
    }
    const pics = [];
    const h = rows.map(r => '<tr>' + r.map(c => {
      const inner = [];
      body(c, inner);
      pics.push(...inner.filter(b => b.k === 'img'));
      const span = +(val(kid(kid(c, 'tcPr'), 'gridSpan')) || 1);
      return `<td${span > 1 ? ` colspan="${span}"` : ''}>` + inner.filter(b => b.k !== 'img').map(b => (b.m ? esc(b.m) + ' ' : '') + b.h.replace(/<\/?t(able|r|d|body)[^>]*>/g, ' ')).join('<br>') + '</td>';
    }).join('') + '</tr>').join('');
    if (plain(h).trim()) blocks.push({ k: 'tbl', h: `<table><tbody>${h}</tbody></table>` });
    blocks.push(...pics);
  }

  function body(n, blocks) {
    for (const c of n.children) switch (c.localName) {
      case 'p': paragraph(c, blocks); break;
      case 'tbl': table(c, blocks); break;
      case 'sdt': body(kid(c, 'sdtContent') || c, blocks); break;
      case 'ins': case 'moveTo': case 'customXml': body(c, blocks); break;
    }
  }

  const blocks = [];
  body(kid(doc.documentElement, 'body'), blocks);

  for (const [part, tag, pre] of [['footnotes.xml', 'footnote', 'f'], ['endnotes.xml', 'endnote', 'e']]) {
    const d = await zip.xml(dir + part);
    if (d) for (const n of kids(d.documentElement, tag)) {
      if (attr(n, 'type')) continue;
      const b = [];
      body(n, b);
      notes[pre + attr(n, 'id')] = b.filter(x => x.h).map(x => `<p>${x.h}</p>`).join('');
    }
  }
  await Promise.all(imgJobs);

  const core = await zip.xml('docProps/core.xml');
  const prop = n => kid(core?.documentElement, n)?.textContent.trim() || '';
  return { blocks, images, notes, title: prop('title'), author: prop('creator') };
}
