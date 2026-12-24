// Перевод интерфейса. Ключ — русская надпись, поэтому в коде видно, что будет на экране.
// Чтобы добавить язык, нужен ещё один словарь в DICT и строка в LANGS.
import { settings, saveSettings } from './db.js';

export const LANGS = { ru: 'Русский', en: 'English' };

const EN = {
  // Библиотека
  'Мои книги': 'My books',
  'Сортировка': 'Sort',
  'Язык': 'Language',
  'Поставьте приложение на экран «Домой».': 'Add this app to your Home Screen.',
  'В Safari нажмите «Поделиться», затем «На экран “Домой”». Книги добавляйте уже оттуда: у Safari и приложения память раздельная.': 'In Safari, tap Share, then “Add to Home Screen”. Add your books from there: Safari and the installed app keep separate storage.',
  'Скрыть подсказку': 'Hide tip',
  'Название или автор': 'Title or author',
  'Книги': 'Books',
  'Здесь появятся ваши книги': 'Your books will appear here',
  'Нажмите «Добавить книгу» и выберите файлы в «Файлах» или iCloud Drive. Можно сразу несколько.': 'Tap “Add book” and choose files from Files or iCloud Drive. You can pick several at once.',
  'Добавить книгу': 'Add book',
  'Порядок книг': 'Sort books',
  'Сначала недавние': 'Recent first',
  'По названию': 'By title',
  'По автору': 'By author',
  'По дате добавления': 'By date added',
  'Не начата': 'Not started',
  'Прочитана': 'Finished',
  'Прочитано {p}': '{p} read',
  'Читать дальше': 'Continue reading',
  'Действия: {t}': 'Actions: {t}',
  'Такой книги нет в библиотеке': 'No such book in your library',
  'Не удалось открыть книгу.': 'Couldn’t open the book.',
  'О книге': 'About this book',
  'Название': 'Title',
  'Автор': 'Author',
  'Сохранить': 'Save',
  'Читать с начала': 'Start from the beginning',
  'Удалить книгу': 'Delete book',
  'Нажмите ещё раз, чтобы удалить': 'Tap again to delete',
  'Книга удалена': 'Book deleted',
  'Книга откроется с первой страницы': 'The book will open at the first page',
  '{n} МБ': '{n} MB',
  '{n} КБ': '{n} KB',
  'скан без текстового слоя': 'scan without a text layer',
  'Без названия': 'Untitled',
  // Добавление файлов
  'Файл {i} из {n}.': 'File {i} of {n}.',
  'Открываю файл': 'Opening file',
  'Готово {p}%': '{p}% done',
  'не хватает места на телефоне': 'not enough space on the phone',
  'не удалось прочитать': 'couldn’t read the file',
  'Не добавлено файлов: {n}.': 'Files not added: {n}.',
  'Добавлено книг: {n}': 'Books added: {n}',
  'Эти книги уже в библиотеке': 'These books are already in your library',
  'Память браузера недоступна. Отключите режим «Частный доступ».': 'Browser storage is unavailable. Turn off Private Browsing.',
  // Чтение
  'Чтение': 'Reading',
  'К списку книг': 'Back to books',
  'Поиск по книге': 'Search in book',
  'Закладка': 'Bookmark',
  'Место в книге': 'Position in book',
  'Оглавление': 'Contents',
  'Закладки': 'Bookmarks',
  'Как книга': 'Book view',
  'Страницы PDF': 'PDF pages',
  'Предыдущая часть': 'Previous section',
  'Это последняя страница': 'This is the last page',
  'Последняя страница главы': 'Last page of the chapter',
  '{d} до конца главы': '{d} left in chapter',
  '{d} до конца книги': '{d} left in book',
  'Конец книги': 'End of book',
  '{p}, осталось {d}': '{p}, {d} left',
  '{m} мин': '{m} min',
  '{h} ч': '{h} h',
  'Страница {a} из {b}': 'Page {a} of {b}',
  'Страница {a}': 'Page {a}',
  'стр. {a}': 'p. {a}',
  'Вернуться на {p}': 'Back to {p}',
  'В этом файле нет глав. Перемещайтесь ползунком внизу экрана или ставьте закладки.': 'This file has no chapters. Use the slider at the bottom of the screen or add bookmarks.',
  'Закладок пока нет. Коснитесь середины страницы и нажмите значок закладки вверху.': 'No bookmarks yet. Tap the middle of a page, then the bookmark icon at the top.',
  'Удалить закладку': 'Delete bookmark',
  'Найти в книге': 'Find in book',
  'Ничего не нашлось. Попробуйте часть слова.': 'Nothing found. Try part of a word.',
  'Показаны первые 200 совпадений': 'Showing the first 200 matches',
  'Найдено: {n}': 'Found: {n}',
  'Примечание': 'Note',
  'Текст примечания не найден': 'Note text not found',
  'Закрыть': 'Close',
  // Вид
  'Аа': 'Aa',
  'А': 'A',
  'Вид': 'Display',
  'Тема': 'Theme',
  'Авто': 'Auto',
  'День': 'Day',
  'Сепия': 'Sepia',
  'Сумерки': 'Dusk',
  'Ночь': 'Night',
  'Уменьшить шрифт': 'Smaller text',
  'Увеличить шрифт': 'Larger text',
  'Шрифт': 'Font',
  'Листание': 'Page turning',
  'Страницы': 'Pages',
  'Прокрутка': 'Scroll',
  'Интервал': 'Spacing',
  'Плотно': 'Tight',
  'Средне': 'Medium',
  'Широко': 'Loose',
  'Поля': 'Margins',
  'Узкие': 'Narrow',
  'Средние': 'Medium',
  'Широкие': 'Wide',
  'Ровный правый край': 'Justify text',
  'Анимация листания': 'Page turn animation',
  'Тёмные страницы в тёмной теме': 'Dark pages in dark themes',
  'Приглушить экран': 'Dim screen',
  // Ошибки
  'Ошибка хранилища': 'Storage error',
  'Книга не найдена в памяти': 'The book is missing from storage',
  'Не удалось открыть страницы': 'Couldn’t open the pages',
  'Этот формат не поддерживается. Подойдут PDF, DOCX, DOC, RTF и TXT': 'This format isn’t supported. Use PDF, DOCX, DOC, RTF or TXT',
  'В файле нет текста': 'The file has no text',
  'Это не документ Word': 'This isn’t a Word document',
  'Документ защищён паролем': 'The document is password-protected',
  'Слишком старый формат Word. Пересохраните файл как .docx': 'This Word format is too old. Save the file again as .docx',
  'Файл .doc повреждён': 'The .doc file is damaged',
  'Внутри файла нет документа Word': 'There is no Word document inside this file',
  'PDF защищён паролем': 'The PDF is password-protected',
  'PDF повреждён или не читается': 'The PDF is damaged or unreadable',
  'Файл повреждён: это не архив docx': 'The file is damaged: not a valid docx',
  'Файл повреждён: не читается содержимое': 'The file is damaged: its contents can’t be read',
  'Неизвестное сжатие внутри файла': 'Unknown compression inside the file',
  'Для файлов Word нужна iOS 16.4 или новее': 'Word files need iOS 16.4 or later',
};
const DICT = { en: EN };
const NAME = { ru: 'Закладка', en: 'Zakladka' }; // подпись под иконкой и заголовок окна

export const lang = () => (settings.lang in LANGS ? settings.lang : 'ru');

/** Надпись на текущем языке; {имя} заменяется значением из vars. */
export const tr = (s, vars) => {
  const r = DICT[lang()]?.[s] ?? s;
  return vars ? r.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : r;
};

export function pages(n) {
  if (lang() === 'en') return `${n} ${n === 1 ? 'page' : 'pages'}`;
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? 'страница' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'страницы' : 'страниц'}`;
}

// Надписи из index.html запоминаем один раз, до того как код начнёт менять страницу.
const fixed = [];
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let n; (n = walker.nextNode());) {
  const s = n.data.trim();
  const node = n;
  if (/[а-яё]/i.test(s)) fixed.push(() => { node.data = node.data.replace(node.data.trim(), () => tr(s)); });
}
for (const e of document.body.querySelectorAll('[aria-label],[placeholder]')) for (const a of ['aria-label', 'placeholder']) {
  const s = e.getAttribute(a);
  if (s) fixed.push(() => e.setAttribute(a, tr(s)));
}

function applyLang() {
  for (const f of fixed) f();
  document.documentElement.lang = lang();
  document.title = NAME[lang()];
  document.querySelector('meta[name=apple-mobile-web-app-title]').content = NAME[lang()];
}

export function setLang(l) {
  saveSettings({ lang: l });
  applyLang();
  dispatchEvent(new Event('langchange'));
}
applyLang();
