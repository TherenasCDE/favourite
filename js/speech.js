// Чтение вслух голосом телефона: по предложениям, с подсветкой и автоматическим листанием.
import { $, el, toast } from './util.js';
import { tr, lang } from './i18n.js';
import { settings, saveSettings } from './db.js';
import { LOCALE, BOOK_LANGS, speaks, continues } from './lang.js';

const synth = window.speechSynthesis;
const RATES = [0.8, 1, 1.2, 1.4, 1.7, 2];
// Шуточные голоса Apple: в английском списке их больше, чем обычных
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Good News|Hysterical|Jester|Junior|Organ|Pipe Organ|Princess|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;
let api, S = null, token = 0, speakTimer, deadline;

export const active = () => !!S;

const DEC = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** HTML блока → текст для голоса без сносок и мягких переносов; map[i] — место символа в тексте блока. */
export function spoken(html) {
  let s = '', o = 0, mute = 0;
  const map = [];
  for (const m of html.matchAll(/<(\/?)(\w+)([^>]*)>|&(amp|lt|gt|quot);|([^<&]|&)/gu)) {
    const [, close, tag, attrs, ent, ch] = m;
    if (tag) {
      if (tag === 'br' || tag === 'td') { s += '\n'; map.push(o); }
      else if (tag === 'sup' || (tag === 'a' && (close || attrs.includes('fn')))) mute = close ? 0 : 1;
      continue;
    }
    const c = ent ? DEC[ent] : ch;
    if (!mute && c !== '\u00ad') { s += c; for (let i = 0; i < c.length; i++) map.push(o + i); }
    o += c.length;
  }
  map.push(o);
  return { s, map };
}

/** Предложения блока: { o, e } — границы в тексте блока, t — что произнести, map — сдвиги. */
export function sentences(html, bookLang) {
  const { s, map } = spoken(html);
  const parts = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(bookLang, { granularity: 'sentence' }).segment(s)].map(x => [x.index, x.segment])
    : [...s.matchAll(/[^.!?…]+[.!?…»"”)]*\s*|[.!?…]+/g)].map(m => [m.index, m[0]]);
  const out = [], whole = [];
  for (const [i, raw] of parts) { // «Mr. Smith», «z. B.», «3. Mai» — точка внутри предложения
    const p = whole.at(-1);
    const quote = bookLang === 'fr' && /^\s*»/.test(raw); // «Vous cherchez quelqu'un ? » demanda-t-il
    if (p && p[1].length < 400 && (quote || continues(p[1], bookLang))) p[1] += raw; else whole.push([i, raw]);
  }
  for (const [i, raw] of whole) {
    if (!/[\p{L}\p{N}]/u.test(raw)) continue;
    const lead = raw.length - raw.trimStart().length, t = raw.trim();
    out.push({ o: map[i + lead], e: map[i + lead + t.length - 1] + 1, t, map: map.slice(i + lead, i + lead + t.length) });
  }
  return out;
}

const segs = b => (S.cache[b] ||= sentences(api.R.c.blocks[b].h, api.R.c.lang));
const voices = () => {
  const rank = v => (/premium/i.test(v.voiceURI + v.name) ? 0 : /enhanced|улучш/i.test(v.voiceURI + v.name) ? 1 : /eloquence/i.test(v.voiceURI) ? 3 : 2);
  return synth.getVoices().filter(v => speaks(v.lang, api.R.c.lang) && !NOVELTY.test(v.name))
    .sort((a, b) => rank(a) - rank(b) || b.localService - a.localService || a.name.localeCompare(b.name));
};
/** «Daniel · Великобритания»: страна нужна, когда у языка несколько произношений. */
function voiceName(v, many) {
  const region = many && v.lang.split(/[-_]/)[1];
  try { return region ? `${v.name} · ${new Intl.DisplayNames([lang()], { type: 'region' }).of(region.toUpperCase())}` : v.name; } catch { return v.name; }
}

function fillVoices() {
  if (!S) return;
  const box = $('#sayVoice'), list = voices(), saved = settings.voices?.[api.R.c.lang];
  box.replaceChildren(new Option(tr('Голос по умолчанию'), ''), ...list.map(v => new Option(voiceName(v, new Set(list.map(x => x.lang)).size > 1), v.voiceURI)));
  box.value = list.some(v => v.voiceURI === saved) ? saved : '';
}

/** Начать с позиции; exact — с предложения под ней, иначе с первого, которое начинается на странице. */
export function start(pos, exact) {
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { toast(tr('Этот браузер не умеет читать вслух')); return; }
  if (synth.getVoices().length && !voices().length) { toast(tr('На телефоне нет голоса для этого языка: {l}. Добавьте его в настройках универсального доступа. Если язык определён неверно, поменяйте его в карточке книги.', { l: BOOK_LANGS[api.R.c.lang] }), 9000); return; }
  const fresh = !S;
  S = { b: pos.b, i: 0, playing: true, cache: S?.cache || {} };
  const list = segs(pos.b), i = list.findIndex(x => exact ? x.e > pos.o : x.o >= pos.o);
  if (i >= 0) S.i = i; else { S.b++; S.i = 0; }
  if (fresh) { api.dock('say'); fillVoices(); $('#sayRate').textContent = rateText(); }
  speak();
}

export function stop() {
  if (!S) return;
  token++;
  clearTimeout(speakTimer);
  clearTimeout(deadline);
  S = null;
  synth.cancel();
  CSS.highlights?.delete('say');
  api.dock(null);
}

function current() {
  const n = api.R.c.blocks.length;
  while (S.b < n && !segs(S.b)[S.i]) { S.b++; S.i = 0; }
  return S.b < n ? segs(S.b)[S.i] : null;
}

function speak() {
  const seg = current();
  if (!seg) { stop(); toast(tr('Книга прочитана до конца')); return; }
  const my = ++token, wasBusy = synth.speaking || synth.pending;
  clearTimeout(speakTimer);
  clearTimeout(deadline);
  if (wasBusy) synth.cancel();
  icon();
  api.follow({ b: S.b, o: seg.o });
  paint();
  const u = S.u = new SpeechSynthesisUtterance(seg.t); // ссылка в S: иначе Safari может собрать объект и не прислать end
  const uri = settings.voices?.[api.R.c.lang], v = uri && synth.getVoices().find(x => x.voiceURI === uri);
  if (v) u.voice = v;
  u.lang = v?.lang || LOCALE[api.R.c.lang] || api.R.c.lang;
  u.rate = settings.rate;
  u.onstart = () => clearTimeout(deadline);
  u.onboundary = e => { if (my === token && S) api.follow({ b: S.b, o: seg.map[e.charIndex] ?? seg.o }); };
  u.onend = () => { if (my === token && S?.playing) { S.i++; speak(); } };
  u.onerror = e => {
    if (my !== token || !S || ['interrupted', 'canceled'].includes(e.error)) return;
    pause();
    toast(tr('Голос прервался. Нажмите «Слушать дальше».'));
  };
  // Сразу после cancel() браузеры теряют новую фразу, поэтому в этом случае короткая пауза
  if (wasBusy) speakTimer = setTimeout(() => my === token && synth.speak(u), 80); else synth.speak(u);
  deadline = setTimeout(() => {
    if (my !== token || !S?.playing || synth.speaking) return;
    pause();
    toast(tr('Голос не отвечает. Проверьте, что звук включён и голос загружен.'), 6000);
  }, 6000);
}

function pause() {
  token++;
  clearTimeout(speakTimer);
  clearTimeout(deadline);
  S.playing = false;
  synth.cancel(); // pause()/resume() в iOS ненадёжны: останавливаемся и продолжаем с начала предложения
  icon();
}
const toggle = () => { if (S.playing) pause(); else { S.playing = true; speak(); } };

function icon() {
  const b = $('#sayPlay');
  $('use', b).setAttribute('href', S.playing ? '#i-pause' : '#i-play');
  b.setAttribute('aria-label', tr(S.playing ? 'Пауза' : 'Слушать дальше'));
}

function step(d) {
  S.i += d;
  if (S.i < 0) {
    while (S.b > 0) { S.b--; const n = segs(S.b).length; if (n) { S.i = n - 1; break; } }
    S.i = Math.max(0, S.i);
  }
  if (S.playing) speak();
  else { const seg = current(); if (seg) { api.follow({ b: S.b, o: seg.o }); paint(); } }
}

/** Подсветка текущего предложения; вызывается и после перевёрстки. */
export function paint() {
  if (!S || !CSS.highlights || typeof Highlight === 'undefined') return;
  const seg = current(), r = seg && api.rangeFor({ b: S.b, o: seg.o, e: S.b, eo: seg.e });
  if (r) { const h = new Highlight(r); h.priority = 2; CSS.highlights.set('say', h); } else CSS.highlights.delete('say');
}

/** Читатель сам перелистнул: продолжаем с новой страницы. */
export function reseat(pos) {
  if (!S) return;
  if (S.playing) start(pos);
  else { const was = S.cache; S = { b: pos.b, i: Math.max(0, sentences(api.R.c.blocks[pos.b].h, api.R.c.lang).findIndex(x => x.o >= pos.o)), playing: false, cache: was }; paint(); }
}

const rateText = () => '×' + String(settings.rate).replace('.', document.documentElement.lang === 'ru' ? ',' : '.');

export function init(a) {
  api = a;
  $('#sayPlay').onclick = toggle;
  $('#sayPrev').onclick = () => step(-1);
  $('#sayNext').onclick = () => step(1);
  $('#sayClose').onclick = stop;
  $('#sayRate').onclick = e => {
    saveSettings({ rate: RATES[(RATES.indexOf(settings.rate) + 1) % RATES.length] });
    e.currentTarget.textContent = rateText();
    if (S.playing) speak();
  };
  $('#sayVoice').onchange = e => {
    saveSettings({ voices: { ...settings.voices, [api.R.c.lang]: e.target.value } });
    if (S.playing) speak();
  };
  synth?.addEventListener?.('voiceschanged', fillVoices);
  document.addEventListener('visibilitychange', () => { // iOS глушит голос при блокировке — продолжаем, когда вернулись
    if (!document.hidden && S?.playing && !synth.speaking) speak();
  });
  addEventListener('pagehide', () => synth?.cancel());
}
