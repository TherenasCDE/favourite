import { settings } from './db.js';

export const FONTS = {
  newyork: ['New York', 'ui-serif, "New York", Georgia, serif'],
  georgia: ['Georgia', 'Georgia, serif'],
  times: ['Times', '"Times New Roman", Times, serif'],
  sf: ['San Francisco', '-apple-system, system-ui, sans-serif'],
  verdana: ['Verdana', 'Verdana, sans-serif'],
};
export const THEMES = {
  auto: ['Авто', 'linear-gradient(#FDFDFB 54%,#000 54%)', '#1A211E'],
  light: ['День', '#FDFDFB', '#1A211E'],
  sepia: ['Сепия', '#F4EAD6', '#382C1E'],
  gray: ['Сумерки', '#34383A', '#DCDDD9'],
  night: ['Ночь', '#000', '#BEC3BF'],
};
const dark = matchMedia('(prefers-color-scheme: dark)');
let reading = false;

export const isDark = () => ['gray', 'night'].includes(document.documentElement.dataset.theme);

export function applyTheme(inReader = reading) {
  reading = inReader;
  const root = document.documentElement;
  root.dataset.theme = settings.theme === 'auto' ? (dark.matches ? 'night' : 'light') : settings.theme;
  const color = getComputedStyle(root).getPropertyValue(reading ? '--page' : '--bg').trim();
  root.style.background = color; // iOS красит этим цветом область вокруг часов
  document.querySelector('meta[name=theme-color]').content = color;
}
dark.addEventListener('change', () => { applyTheme(); dispatchEvent(new Event('themechange')); });
