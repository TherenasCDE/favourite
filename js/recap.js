// «На чём вы остановились»: после перерыва показывает конец прочитанного. Без интернета и без ИИ.
import { $, el, plain, openSheet } from './util.js';
import { tr, lang } from './i18n.js';
import { settings } from './db.js';

const BREAK = 6 * 3600e3; // после такого перерыва память о тексте стоит освежить
const SESSION = 30 * 60e3;
const LENGTH = 460;

function ago(ms) {
  const f = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(Date.now() - ms).setHours(0, 0, 0, 0)) / 864e5);
  if (days < 1) return f.format(-Math.max(1, Math.round(ms / 3600e3)), 'hour');
  if (days < 14) return f.format(-days, 'day');
  if (days < 60) return f.format(-Math.round(days / 7), 'week');
  return f.format(-Math.round(days / 30), 'month');
}

/** Последние абзацы перед позицией, с начала предложения. */
export function before(blocks, pos) {
  const out = [];
  let left = LENGTH;
  for (let i = pos.b; i >= 0 && left > 60; i--) {
    if (blocks[i].k === 'img' || blocks[i].k === 'tbl') continue;
    let t = plain(blocks[i].h.replace(/<a class="fn"[^>]*>\*<\/a>|<sup>.*?<\/sup>/g, '').replace(/<br>/g, ' ')).replace(/\u00ad/g, '');
    if (i === pos.b) t = t.slice(0, pos.o);
    t = t.trim();
    if (!t) continue;
    if (t.length > left) {
      const cut = t.slice(-left), s = cut.search(/[.!?…]["»”)]?\s+[\p{Lu}«"—–]/u);
      t = '…' + (s >= 0 && s < cut.length - 80 ? cut.slice(s + 1).replace(/^["»”)]?\s+/, '') : cut.slice(cut.indexOf(' ') + 1));
    }
    out.unshift({ t, head: blocks[i].k[0] === 'h' });
    left -= t.length;
    if (blocks[i].k === 'h1' || blocks[i].k === 'h2') break; // начало главы — дальше чужой контекст
  }
  return out;
}

/** Отметить начало сеанса и, если был перерыв, показать напоминание. */
export function visit(R, percent) {
  const st = R.state, now = Date.now(), gap = now - (st.seen || now);
  const from = st.from ?? 0, to = st.pct;
  if (!st.seen || gap > SESSION) st.from = st.pct;
  st.seen = now;
  if (gap < BREAK || !settings.recap || R.view !== 'text' || to <= 0 || to >= 1 || $('dialog[open]')) return;
  const text = before(R.c.blocks, st.pos);
  if (!text.length) return;
  $('#recapWhen').textContent = tr('Вы читали {when} и остановились на {p}.', { when: ago(gap), p: percent(to) }) +
    (to - from >= 0.01 ? ' ' + tr('В тот раз прочитали от {a} до {b}.', { a: percent(from), b: percent(to) }) : '');
  $('#recapText').replaceChildren(...text.map(x => el('p', x.head ? 'rh' : '', x.t)));
  openSheet($('#recapSheet'));
  $('#recapBody').scrollTop = 1e6; // самое свежее — в конце
}

export const needed = st => Date.now() - (st.seen || Date.now()) > BREAK;
