// Sets the theme and text size before the app loads, so a dark screen never flashes white.
(function () {
  var root = document.documentElement;
  try {
    var saved = JSON.parse(localStorage.getItem('notes.settings') || '{}');
    var pref = saved.theme || 'system';
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.textSize = saved.textSize || 'default';
  } catch (e) {
    root.dataset.theme = 'light';
  }
})();
