// Приложение целиком хранится на устройстве и открывается без интернета.
// При изменении любых файлов увеличьте номер версии.
const VERSION = 'zakladka-5';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/util.js', 'js/i18n.js', 'js/db.js', 'js/theme.js', 'js/reader.js', 'js/quotes.js', 'js/speech.js', 'js/pace.js', 'js/recap.js', 'js/lang.js', 'js/pdfview.js', 'js/importer.js', 'js/structure.js',
  'js/zip.js', 'js/parse-text.js', 'js/parse-docx.js', 'js/parse-doc.js', 'js/parse-pdf.js',
  'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('zakladka-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
