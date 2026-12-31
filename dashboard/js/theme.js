// Light or dark theme: the sun/moon button in the top bar. The choice is remembered per browser;
// with no choice yet, the system setting decides (and keeps deciding when it changes).
const THEME_KEY = 'aio.theme';
const systemDark = () => !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
const themeNow = () => document.documentElement.dataset.theme || (systemDark() ? 'dark' : 'light');
function setTheme(t, save = true) {
  document.documentElement.dataset.theme = t;
  if (save) { try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ } }
}
function toggleTheme() {
  setTheme(themeNow() === 'dark' ? 'light' : 'dark');
}

// Kept in a variable: a MediaQueryList with no reference can be garbage collected and stop firing.
const darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
function onSystemThemeChange(fn) { if (darkQuery) darkQuery.addEventListener('change', fn); }

export { THEME_KEY, systemDark, themeNow, setTheme, toggleTheme, darkQuery, onSystemThemeChange };
