import { addBook } from './db.js';
import { tr } from './i18n.js';
import { buildBook } from './structure.js';
import { parseText } from './parse-text.js';

// Увеличивать при улучшении разбора: книга, добавленная раньше, при повторном добавлении обновится на месте
const PARSER = 3;

const sane = s => {
  s = (s || '').replace(/\s+/g, ' ').trim();
  return s.length > 1 && s.length < 200 && /\p{L}{2}/u.test(s) && !/[\uFFFD\u0000-\u001f]/.test(s)
    && !/untitled|microsoft word|без названия|\.(docx?|pdf|indd|rtf|txt)$|^(user|admin|пользователь|администратор)$/i.test(s) ? s : '';
};

function names(fileName, parsed) {
  let title = fileName.replace(/\.[^.]{1,5}$/, '').replace(/[_+]+/g, ' ').replace(/\s*\((\d+)\)$/, '').replace(/\s+/g, ' ').trim();
  let author = sane(parsed.author);
  const m = title.match(/^(\p{Lu}[\p{L}.'’]*(?:\s\p{Lu}[\p{L}.'’]*){1,2})\s+[-–—]\s+(.+)$/u); // «Имя Фамилия - Название»
  if (m) [, author, title] = m;
  else if (!/\p{L}{3}/u.test(title)) title = sane(parsed.title) || title; // имя файла вроде 12345.pdf
  else if (author && title.startsWith(author)) title = title.slice(author.length).replace(/^[\s.,–—-]+/, '') || title; // «Автор. Название»
  return { title: title || tr('Без названия'), author };
}

async function imageSizes(images) {
  await Promise.all(images.map(async im => {
    if (!im) return;
    const url = URL.createObjectURL(new Blob([im.data], { type: im.type }));
    try {
      const i = new Image();
      i.src = url;
      await i.decode();
      im.w = i.naturalWidth || 600;
      im.h = i.naturalHeight || 400;
    } catch { im.w = 0; } finally { URL.revokeObjectURL(url); }
  }));
}

/** Разбор одного файла и сохранение в библиотеку. onProgress(доля 0..1) */
export async function importFile(file, existing, onProgress) {
  const dup = existing.find(b => b.fileName === file.name && b.size === file.size);
  if (dup?.parser === PARSER) return { dup };
  const buf = await file.arrayBuffer();
  const sig = new Uint8Array(buf, 0, Math.min(1024, buf.byteLength));
  const head = String.fromCharCode(...sig);
  let parsed, format;
  // Смотрим на содержимое, а не на расширение: «.doc» часто оказывается rtf или docx.
  if (head.includes('%PDF-')) {
    format = 'PDF';
    parsed = await (await import('./parse-pdf.js')).parsePdf(buf, (n, all) => onProgress(n / all));
  } else if (head.startsWith('PK')) {
    format = 'DOCX';
    parsed = await (await import('./parse-docx.js')).parseDocx(buf);
  } else if (sig[0] === 0xd0 && sig[1] === 0xcf) {
    format = 'DOC';
    parsed = (await import('./parse-doc.js')).parseDoc(buf);
  } else if (head.startsWith('{\\rtf')) {
    format = 'RTF';
    parsed = (await import('./parse-doc.js')).parseRtf(buf);
  } else if (/\.(txt|text|md|markdown|log)$/i.test(file.name) || /^text\/(plain|markdown)/.test(file.type)) {
    const md = /\.(md|markdown)$/i.test(file.name);
    format = md ? 'MD' : 'TXT';
    parsed = parseText(buf, md);
  } else throw new Error('Этот формат не поддерживается. Подойдут PDF, DOCX, DOC, RTF и TXT');

  if (!parsed.blocks.length && !parsed.scanned) throw new Error('В файле нет текста');
  if (parsed.images?.length) {
    await imageSizes(parsed.images);
    parsed.blocks = parsed.blocks.filter(b => b.k !== 'img' || parsed.images[b.i]?.w);
  }
  const content = buildBook(parsed);
  const meta = {
    id: dup?.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    parser: PARSER,
    ...names(file.name, parsed),
    format, fileName: file.name, size: file.size, added: Date.now(),
    cover: parsed.cover || null, pages: parsed.numPages || 0, ratios: parsed.ratios || null, scanned: !!parsed.scanned, chars: content.chars,
  };
  await addBook(meta, content, format === 'PDF' ? new Blob([buf], { type: 'application/pdf' }) : null);
  return { meta };
}
