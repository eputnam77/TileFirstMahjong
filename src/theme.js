// Light or dark. 'auto' follows the computer until the player presses the button.
// style.css has the colors: data-theme on the page overrides the computer's setting.
export const THEMES = ['auto', 'light', 'dark'];
export const isDark = (theme, computerIsDark) => theme === 'dark' || (theme === 'auto' && computerIsDark);

// get and set read and keep the choice. The button names what it switches to.
export function wireTheme(button, get, set) {
  const computer = matchMedia('(prefers-color-scheme: dark)');
  const show = () => {
    const dark = isDark(get(), computer.matches), label = dark ? 'Switch to light mode' : 'Switch to dark mode';
    if (get() === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = get();
    button.textContent = dark ? '☀️' : '🌙';
    button.title = label;
    button.setAttribute('aria-label', label);
  };
  button.addEventListener('click', () => { set(isDark(get(), computer.matches) ? 'light' : 'dark'); show(); });
  computer.addEventListener('change', show);
  show();
}
