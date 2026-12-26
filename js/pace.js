// Линейка, которая удерживает взгляд на строке, и автолистание с заданной скоростью.
import { $, toast, clamp } from './util.js';
import { tr } from './i18n.js';
import { settings, saveSettings } from './db.js';

let api, P = null; // P — идущее автолистание: { on, timer, raf }
let line = 0, key = '', rows = [];

/* ═════════ Линейка ═════════ */

const size = () => settings.ruler;
export const ruled = () => size() > 0 && api.R?.view === 'text' && !api.speaking();

/** Поставить линейку на странице; toEnd — на последние строки (листаем назад). */
export function ruler(toEnd) {
  const box = $('#ruler');
  box.hidden = !ruled() || !api.R.cur;
  if (box.hidden) { key = ''; return; }
  const band = $('i', box);
  if (!api.paged()) { // при прокрутке линейка стоит на месте, а текст едет под ней
    const h = size() * settings.size * settings.leading;
    band.style.top = api.R.H * 0.34 + 'px';
    band.style.height = h + 'px';
    return;
  }
  const k = `${api.R.cur.s}:${api.R.cur.page}:${api.R.cur.pages}`;
  if (k !== key) {
    key = k;
    rows = api.lines();
    line = toEnd ? Math.max(0, Math.floor((rows.length - 1) / size()) * size()) : 0;
  }
  const a = rows[line], z = rows[Math.min(rows.length, line + size()) - 1];
  if (!a) { box.hidden = true; return; }
  band.style.top = a.t - 3 + 'px';
  band.style.height = z.b - a.t + 6 + 'px';
}
export const forget = () => { key = ''; };

/** Сдвинуть линейку на шаг; false — страница кончилась, пора листать. */
export function step(d) {
  if (!ruled() || !api.paged() || !rows.length) return false;
  const next = line + d * size();
  if (next < 0 || next >= rows.length) return false;
  line = next;
  ruler();
  if (P?.on) schedule();
  return true;
}

/* ═════════ Автолистание ═════════ */

export const running = () => !!P;
const cpm = () => settings.wpm * 6; // слово с пробелом — около 6 знаков
const busy = () => document.hidden || $('#reader').classList.contains('bars') || !!$('dialog[open]') || !getSelection().isCollapsed;

export function start() {
  if (P) return;
  P = { on: true };
  api.dock('pace');
  draw();
  run();
}

export function stop() {
  if (!P) return;
  halt();
  P = null;
  api.dock(null);
}

function halt() {
  clearTimeout(P.timer);
  cancelAnimationFrame(P.raf);
  progress(0);
}

function draw() {
  const b = $('#pacePlay');
  $('use', b).setAttribute('href', P.on ? '#i-pause' : '#i-play');
  b.setAttribute('aria-label', tr(P.on ? 'Пауза' : 'Продолжить'));
  $('#paceOut').textContent = tr('{n} слов в минуту', { n: settings.wpm });
}

/** Полоска: сколько времени осталось до следующего шага. */
function progress(ms) {
  const l = $('#paceLine');
  l.style.transition = 'none';
  l.style.transform = 'scaleX(0)';
  if (!ms) return;
  l.getBoundingClientRect();
  l.style.transition = `transform ${ms}ms linear`;
  l.style.transform = 'scaleX(1)';
}

function run() { halt(); if (P.on) api.paged() ? schedule() : glide(); }

function schedule() {
  clearTimeout(P.timer);
  let chars = api.pageChars();
  if (ruled() && rows.length) chars *= Math.min(size(), rows.length - line) / rows.length;
  const ms = clamp(chars / cpm() * 60000, 900, 600000);
  progress(ms);
  const fire = () => {
    if (!P?.on) return;
    if (busy()) { P.timer = setTimeout(fire, 700); return; }
    if (step(1)) return;
    if (!api.turn(1)) stop();
  };
  P.timer = setTimeout(fire, ms);
}

function glide() {
  const stage = $('#stage');
  let y = stage.scrollTop, last = 0;
  const frame = t => {
    if (!P?.on) return;
    P.raf = requestAnimationFrame(frame);
    const dt = Math.min(100, t - (last || t));
    last = t;
    if (busy() || api.touching()) { y = stage.scrollTop; return; }
    if (Math.abs(stage.scrollTop - y) > 3) y = stage.scrollTop; // читатель прокрутил сам
    y += cpm() / 60000 * dt * api.pxPerChar();
    stage.scrollTop = y;
    if (stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1) {
      if (api.nextSection()) y = stage.scrollTop; else { stop(); toast(tr('Это последняя страница')); }
    }
  };
  P.raf = requestAnimationFrame(frame);
}

/** Страница сменилась или книга перевёрстана. */
export function moved(back) {
  ruler(back);
  if (P?.on && api.paged()) schedule();
}
export const relaid = () => { if (P) run(); };

export function init(a) {
  api = a;
  $('#pacePlay').onclick = () => { P.on = !P.on; draw(); run(); };
  $('#paceClose').onclick = stop;
  const speed = d => { saveSettings({ wpm: clamp(settings.wpm + d, 60, 600) }); draw(); if (P.on && api.paged()) schedule(); };
  $('#paceSlow').onclick = () => speed(-20);
  $('#paceFast').onclick = () => speed(20);
}
