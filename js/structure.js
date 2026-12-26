// Общая обработка после разбора: главы, оглавление и деление книги на части для быстрой вёрстки.
import { plain } from './util.js';
import { detectLang } from './lang.js';

const ORD = 'перв|втор|трет|четв|пят|шест|седьм|восьм|девят|десят|одиннадц|двенадц|тринадц|четырнадц|пятнадц|шестнадц|семнадц|восемнадц|девятнадц|двадц|тридц|сорок|перша|перший|друг|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third' +
  '|erst|zwei|dritt|drei|vier|fünf|sechs|sieb|acht|neun|zehn|elf|zwölf|premi|deuxi|trois|quatr|cinq|sept|huit|neuv|dixi|onzi|douzi' +
  '|pierwsz|drug|trzec|czwart|piąt|szóst|siódm|ósm|dziewiąt|dziesiąt|jedenast|dwunast|første|andre|tredje|fjerde|femte|sjette|sjuende|syvende|åttende|niende|tiende|ellevte|tolvte';
const PART = 'глава|часть|книга|том|раздел|розділ|частина|chapter|part|book|kapitel|teil|buch|band|abschnitt|chapitre|partie|livre|tome|rozdział|część|księga|tom|kapittel|del|bok';
export const CHAPTER = new RegExp(
  `^(?:${PART})\\s+(?:№\\s*)?(?:\\d{1,3}|[ivxlcхі]{1,7}(?:er|re|e)?|(?:${ORD})\\p{L}*)(?=[\\s.:,—–-]|$)` +
  `|^(?:\\d{1,3}\\.|(?:${ORD})\\p{L}*)\\s+(?:${PART})(?=\\s*$|\\s*[.:]\\s)` + // «Erstes Kapitel», «Pierwszy rozdział», «3. kapittel»
  `|^(?:пролог|эпилог|введение|предисловие|послесловие|заключение|вступление|вступ|епілог|передмова|післямова|prologue|epilogue|introduction|preface|foreword|afterword|conclusion` +
  `|prolog|epilog|vorwort|einleitung|einführung|nachwort|schluss|épilogue|avant-propos|préface|postface|wstęp|przedmowa|wprowadzenie|posłowie|zakończenie|forord|innledning|etterord)[.:]?$`, 'iu');

const MAX = 80000; // символов в одной части: больше — iPhone заметно задумывается при вёрстке
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function buildBook({ blocks, images = [], notes = {}, outline = [] }) {
  const text = blocks.map(b => plain(b.h).trim());
  const isHead = b => b.k[0] === 'h';

  // В документе нет стилей заголовков — ищем «Глава 1», «Пролог» и короткие жирные строки.
  if (!blocks.some(isHead)) {
    let found = 0;
    blocks.forEach((b, i) => { if (b.k === 'p' && text[i].length < 90 && CHAPTER.test(text[i])) { b.k = 'h2'; found++; } });
    if (!found) {
      const bold = blocks.filter((b, i) => b.bold && b.k === 'p' && /\p{L}|\d/u.test(text[i]) && !/[.,;:]$/.test(text[i]));
      if (bold.length >= 2 && bold.length < blocks.length * 0.2) for (const b of bold) b.k = 'h2';
    }
  }
  for (const b of blocks) {
    if (isHead(b)) b.h = b.h.replace(/^(<b>)([\s\S]*)<\/b>$/, (m, _, t) => t.includes('</b>') ? m : t);
    delete b.bold;
    if (isHead(b)) delete b.gap; // у заголовка уже есть свой отступ
  }

  let toc = [];
  const breaks = new Set();
  if (outline.length) {
    let from = 0;
    for (const o of outline) {
      const first = blocks.findIndex((b, i) => i >= from && b.pg >= o.pg);
      let b = first < 0 ? null : first;
      const key = norm(o.t);
      for (let i = first; i >= 0 && i < blocks.length && blocks[i].pg <= o.pg; i++) {
        const t = norm(text[i]);
        if (t && key && t.length < 200 && (t.startsWith(key) || (key.startsWith(t) && t.length > 3))) {
          b = i;
          if (text[i].length < 160 && !isHead(blocks[i])) { blocks[i].k = 'h2'; blocks[i].a = 'c'; }
          break;
        }
      }
      if (b != null) from = b;
      toc.push({ t: o.t, l: o.l, b, pg: o.pg });
      if (o.l === 0 && b != null) breaks.add(b);
    }
  } else {
    const levels = blocks.filter(isHead).map(b => +b.k[1]);
    const count = n => levels.filter(l => l === n).length;
    let top = Math.min(...levels);
    // Верхний уровень только в самом начале — это название книги, а главы уровнем ниже
    const early = Math.ceil(blocks.length * 0.03) + 3;
    while (levels.some(l => l > top) && (count(top) === 1 || blocks.every((b, i) => +b.k[1] !== top || i < early))) top = Math.min(...levels.filter(l => l > top));
    blocks.forEach((b, i) => {
      if (!isHead(b)) return;
      const lvl = Math.max(0, b.k[1] - top), last = toc.at(-1);
      if (last && last.end === i - 1 && last.t.length < 60 && CHAPTER.test(last.t) && !CHAPTER.test(text[i])) { // «Глава 1» + «Название» → один пункт
        last.t += ' · ' + text[i];
        last.end = i;
        return;
      }
      toc.push({ t: text[i], l: lvl, b: i, pg: b.pg, end: i, k: b.k });
      if (+b.k[1] <= top) breaks.add(i);
    });
    toc = toc.map(({ t, l, b, pg }) => ({ t: t.slice(0, 160), l, b, pg }));
  }

  // Части: по главам, а слишком длинные главы — по границе абзаца.
  const sections = [];
  let sec = null;
  blocks.forEach((b, i) => {
    const n = b.k === 'img' ? 300 : text[i].length;
    const enough = sec && sec.chars > 500;
    if (!sec || (breaks.has(i) && enough) || (isHead(b) && sec.chars > MAX / 2) || sec.chars + n > MAX) {
      sec = { from: i, to: i, chars: 0 };
      sections.push(sec);
    }
    b.n = n;
    sec.chars += n;
    sec.to = i + 1;
  });

  return { blocks, images, notes, toc, sections, lang: detectLang(blocks), chars: sections.reduce((s, x) => s + x.chars, 0) };
}
