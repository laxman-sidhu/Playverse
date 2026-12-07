// Hash-based SPA router (works on GitHub Pages without server rewrites).
// Supports browser back/forward. Routes: #/, #/games, #/how, #/about,
// #/join/CODE, #/room/CODE
const routes = new Map();
let leaveHook = null;

export const route = (name, fn) => routes.set(name, fn);

export function parse() {
  const [name = 'home', ...params] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return {
    name: routes.has(name) ? name : 'notfound',
    params: params.map(p => { try { return decodeURIComponent(p); } catch { return p; } })
  };
}

export function go(path) {
  const h = '#' + path;
  if (location.hash === h) render();
  else location.hash = h;
}

// Called once when the current view is left (e.g. to detach room listeners).
export function onLeave(fn) { leaveHook = fn; }

async function render() {
  const r = parse();
  if (leaveHook) {
    const f = leaveHook;
    leaveHook = null;
    try { await f(r); } catch (e) { console.warn(e); }
  }
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === r.name));
  document.body.classList.remove('nav-open');
  window.scrollTo(0, 0);
  try { await routes.get(r.name)(...r.params); }
  catch (e) { console.error(e); }
  document.getElementById('main')?.focus({ preventScroll: true });
}

export function startRouter() {
  window.addEventListener('hashchange', render);
  render();
}
