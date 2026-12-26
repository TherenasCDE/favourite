// Языки книг: определение по тексту, названия, коды голосов, сокращения.
import { plain } from './util.js';

export const BOOK_LANGS = { ru: 'Русский', en: 'English', de: 'Deutsch', fr: 'Français', pl: 'Polski', nb: 'Norsk', uk: 'Українська' };
export const LOCALE = { ru: 'ru-RU', en: 'en-US', de: 'de-DE', fr: 'fr-FR', pl: 'pl-PL', nb: 'nb-NO', uk: 'uk-UA' };
/** Подходит ли голос книге: норвежские голоса помечают и nb, и no, и nn. */
export const speaks = (voiceLang, lang) => {
  const v = voiceLang.toLowerCase().split(/[-_]/)[0];
  return v === lang || (lang === 'nb' && (v === 'no' || v === 'nn'));
};

// Самые частые служебные слова: по ним язык узнаётся уже на паре абзацев
const WORDS = {
  en: 'the and of to in that was he it his is with as had for she not her but at on him they be this have from you which all were said would',
  de: 'der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass daß sie nach wird bei ich war noch wie aber',
  fr: 'de la le et les des en un du une que est pour qui dans par plus pas au sur ne se ce il sont je avec son elle mais nous vous était cette comme',
  pl: 'i w nie na się z do to że jest o jak a po co tak za od ale czy tylko by jego był przez dla już być ja go mu ją który była było ze jej',
  nb: 'og i det er en til som på de for av ikke den har jeg å med et var han at seg om så vi hun fra men du kunne da ham skulle hadde',
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([l, w]) => [l, new Set(w.split(' '))]));
const LETTERS = { de: /[ßäöü]/g, fr: /[çèêàùûîœ]/g, pl: /[ąęłśżźćń]/g, nb: /[æøå]/g };

export function detectText(s) {
  s = s.toLowerCase();
  const cyr = (s.match(/[а-яёіїєґ]/g) || []).length, words = s.match(/\p{L}+/gu) || [];
  if (cyr > (s.match(/[a-z]/g) || []).length) return (s.match(/[іїєґ]/g) || []).length > cyr * 0.02 ? 'uk' : 'ru';
  let best = 'en', top = 0;
  for (const l of Object.keys(SETS)) {
    const score = words.reduce((n, w) => n + SETS[l].has(w), 0) + (LETTERS[l] ? (s.match(LETTERS[l]) || []).length * 0.5 : 0);
    if (score > top) { top = score; best = l; }
  }
  return best;
}

/** Смотрим начало и середину: в начале бывают выходные данные на другом языке. */
export function detectLang(blocks) {
  const take = i => { let s = ''; for (; i < blocks.length && s.length < 15000; i++) s += plain(blocks[i].h) + ' '; return s; };
  return detectText(blocks.length > 60 ? take(0).slice(0, 5000) + take(blocks.length >> 1) : take(0));
}

/** Склеить строки абзаца: перенос убрать, а настоящий дефис («что-то», «peut-être», «Vor- und Nachteile») оставить. */
export function joinLines(a, b) {
  if (a.endsWith('\u00ad')) return a.slice(0, -1) + b;
  if (/\p{L}[-‐]$/u.test(a) && /^\p{Ll}/u.test(b)) {
    if (/^(und|oder|bzw|sowie|og|eller)(?!\p{L})/u.test(b)) return a + ' ' + b;
    const keep = /(^|[\s(«"])(кое|кой|из|по|во|в)[-‐]$/i.test(a) || /^(то|либо|нибудь|таки|ка|де|il|elle|ils|elles|vous|nous|même|mêmes|être|là)(?!\p{L})/u.test(b);
    return (keep ? a : a.slice(0, -1)) + b;
  }
  return a + ' ' + b;
}

// После этих сокращений точка не конец предложения
const ABBR = {
  en: 'Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr|vs|No|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Mt|e\\.g|i\\.e',
  de: 'Dr|Prof|Nr|Hr|Fr|Frl|St|bzw|ca|z\\. ?B|d\\. ?h|u\\. ?a|z|d|u|Abb|Bd|Jh|geb|vgl',
  fr: 'MM|Mme|Mmes|Mlle|Mlles|Dr|St|Ste|cf|av|apr|p|Mgr|Me',
  pl: 'dr|prof|np|tzw|ul|św|r|m\\.in|ks|pt|tj|inż|mgr|gen|płk|al',
  nb: 'dr|Dr|nr|Nr|kl|bl\\.a|f\\.eks|ca|prof|Prof|St|dvs|mr|Mr|fru',
  ru: 'г|гг|т\\. ?е|т\\. ?к|т|им|ул|проф|св|стр|см|гр|тыс|руб|акад|ср',
};
ABBR.uk = ABBR.ru;
const END = {};
const HEAD = /(?:^|[\s(«"„“‚‘-])\p{Lu}\.\s*$/u; // инициал: «J. Smith», «M. Dupont»
const ORDINAL = /(?:^|\s)\d{1,2}\.\s*$/; // «am 3. Mai», «den 17. mai»

/** Точка в конце отрывка — часть сокращения, а не конец предложения. */
export function continues(text, lang) {
  END[lang] ??= new RegExp(`(?:^|[\\s(«"„“])(?:${(ABBR[lang] || ABBR.en).replace(/(^|\|)(\p{Ll})/gu, (_, a, c) => `${a}[${c}${lang === 'en' ? '' : c.toUpperCase()}]`)})\\.\\s*$`, 'u');
  return END[lang].test(text) || HEAD.test(text) || (['de', 'nb', 'pl'].includes(lang) && ORDINAL.test(text));
}
