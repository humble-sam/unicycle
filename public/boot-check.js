// Runs synchronously right after #root is parsed (external file: the CSP forbids inline scripts).
// 1) The homepage hero is prerendered in index.html for a fast first paint; drop it on any other path so deep
//    links never flash the homepage. 2) Show a fallback only if the app never mounts (e.g. a failed download).
(function () {
  var root = document.getElementById('root');
  var pre = root && root.querySelector('[data-prerender]');
  if (pre && window.location.pathname !== '/') pre.parentNode.removeChild(pre);
  // Dark mode before React mounts (matches next-themes' stored choice) to avoid a light flash.
  try {
    var t = localStorage.getItem('unicycle.theme');
    var dark = t === 'dark' || ((!t || t === 'system') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) { /* storage unavailable */ }
  window.setTimeout(function () {
    var fallback = document.getElementById('boot-fallback');
    var stillStatic = !root || root.childElementCount === 0 || root.querySelector('[data-prerender]');
    if (fallback && stillStatic) fallback.style.display = 'flex';
  }, 10000);
})();
