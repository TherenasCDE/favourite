// Книги лежат в IndexedDB на самом устройстве; место чтения, закладки и настройки — в localStorage,
// потому что туда можно успеть записать, даже когда iOS выгружает приложение.
let dbp;

function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('zakladka', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta', { keyPath: 'id' });
      r.result.createObjectStore('content', { keyPath: 'id' });
      r.result.createObjectStore('files', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      r.result.onclose = () => { dbp = null; };
      res(r.result);
    };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => res(req?.result);
    t.onerror = t.onabort = () => rej(t.error || new Error('Ошибка хранилища'));
  });
}

export const listBooks = () => tx(['meta'], 'readonly', t => t.objectStore('meta').getAll());
export const getContent = id => tx(['content'], 'readonly', t => t.objectStore('content').get(id));
export const getFile = id => tx(['files'], 'readonly', t => t.objectStore('files').get(id));
export const putMeta = m => tx(['meta'], 'readwrite', t => t.objectStore('meta').put(m));

export const addBook = (meta, content, file) => tx(['meta', 'content', 'files'], 'readwrite', t => {
  t.objectStore('meta').put(meta);
  t.objectStore('content').put({ id: meta.id, ...content });
  if (file) t.objectStore('files').put({ id: meta.id, blob: file });
});

export async function removeBook(id) {
  await tx(['meta', 'content', 'files'], 'readwrite', t => {
    for (const s of ['meta', 'content', 'files']) t.objectStore(s).delete(id);
  });
  localStorage.removeItem('state:' + id);
}

const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* хранилище недоступно */ } };

/** Состояние чтения: { pos:{b,o,pg}, pct, opened, seen, from, marks:[], quotes:[], view } */
export const getState = id => readJSON('state:' + id, { pct: 0, marks: [] });
export const setState = (id, s) => writeJSON('state:' + id, s);

const DEFAULTS = {
  theme: 'auto', font: 'newyork', size: 20, leading: 1.5, margin: 26,
  justify: true, flow: 'pages', animate: true, dim: 0, invert: true, sort: 'recent', last: null, lang: 'ru',
  footL: 'chapter', footR: 'percent', recap: true, ruler: 0, wpm: 200, rate: 1, voices: {}, ink: 1,
};
export const settings = { ...DEFAULTS, ...readJSON('settings', {}) };
export const saveSettings = patch => { Object.assign(settings, patch); writeJSON('settings', settings); };
