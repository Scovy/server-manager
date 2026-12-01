/* Theme bootstrap — resolves the stored System/Light/Dark preference and
 * pins the result on <html data-theme> before first paint, so the panel
 * opens without a wrong-scheme flash. Loaded from /public as a classic
 * head script so strict CSPs (script-src 'self') need no inline exception,
 * and it runs before the bundle executes.
 * Storage can be blocked (private mode, site-data policy): fall back to the
 * OS scheme. Matches src/theme/theme.ts, which takes over after mount. */
(function () {
  var preference = null;
  try {
    preference = localStorage.getItem('homelab-theme');
  } catch (error) {
    /* blocked: use the OS scheme below */
  }
  var dark;
  if (preference === 'dark' || preference === 'light') {
    dark = preference === 'dark';
  } else {
    dark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  var meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute(
      'content',
      preference === 'dark' || preference === 'light' ? preference : 'light dark'
    );
  }
})();
