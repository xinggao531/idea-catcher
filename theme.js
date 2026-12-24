// The three color themes (colors are in styles.css). Loaded before the page is
// drawn, so it never flashes in the wrong colors. Until someone picks a theme,
// it follows the phone's light or dark mode.
(() => {
  const BACKGROUND = { pine: '#12282b', cream: '#f9eddb', plum: '#30202a' }; // same as --bg
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const theme = {
    /** The theme to show for a saved choice, which may be empty. */
    resolve: (name) => (name in BACKGROUND ? name : dark.matches ? 'pine' : 'cream'),
    /** Without a name, shows the one saved on this device. */
    apply(name = localStorage.getItem('ic.theme') || '') {
      const shown = theme.resolve(name);
      document.documentElement.dataset.theme = shown;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BACKGROUND[shown]);
    },
  };
  window.theme = theme;
  theme.apply();
  dark.addEventListener('change', () => theme.apply());
})();
