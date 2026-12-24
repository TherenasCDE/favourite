export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** Текст блока: совпадает с textContent его HTML, поэтому смещения символов общие для поиска и вёрстки. */
export const plain = html => html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot);/g, (_, n) => ENT[n]);

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

let toastTimer;
export function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

/** Открыть <dialog> как нижнюю шторку; закрывается касанием фона и свайпом вниз за шапку. */
export function openSheet(dlg) {
  if (dlg.open) return;
  dlg.style.transform = '';
  dlg.showModal();
  if (dlg.dataset.wired) return;
  dlg.dataset.wired = '1';
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  const head = $('.sheet-head', dlg);
  if (!head) return;
  let y0 = null;
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button,input')) return;
    y0 = e.clientY;
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (y0 != null) dlg.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`;
  });
  const end = e => {
    if (y0 == null) return;
    const d = e.clientY - y0;
    y0 = null;
    dlg.style.transform = '';
    if (d > 70) dlg.close();
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}
