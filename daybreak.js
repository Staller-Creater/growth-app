// Daybreak shared design behaviour. Loaded by every page.
(() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const make = (cls, tag = 'div') => Object.assign(document.createElement(tag), {className: cls});

  // Small sun icon in the browser tab
  if (!document.querySelector('link[rel~="icon"]')) {
    const l = document.createElement('link'); l.rel = 'icon';
    l.href = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='34' fill='%23F4B860'/%3E%3C/svg%3E";
    document.head.append(l);
  }
  // Phone browser bar follows the theme
  const meta = Object.assign(document.createElement('meta'), {name: 'theme-color'}); document.head.append(meta);
  const syncMeta = () => meta.content = root.dataset.theme === 'dark' ? '#0F1A2B' : '#EAF2EF';
  syncMeta();

  // ---------- Sky ----------
  const sky = make('sky'); sky.setAttribute('aria-hidden', 'true');
  const clouds = make('clouds'), stars = make('stars');
  [[8, 70, 34], [22, 120, 44], [48, 90, 38]].forEach(([top, w, secs], i) => {
    const c = make('cloud'); c.style.cssText = `top:${top}%;width:${w * 2}px;--d:${secs * 3}s;animation-delay:-${i * 40}s`; clouds.append(c);
  });
  for (let i = 0; i < 70; i++) {
    const s = make('star'), z = 1 + Math.random() * 2.4;
    s.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 78}%;--s:${z}px;--d:${2 + Math.random() * 4}s;--dl:-${Math.random() * 6}s`;
    stars.append(s);
  }
  const shoot = make('shoot'); stars.append(shoot);
  sky.append(clouds, stars);

  // The login page already has its own big sun, so only the other pages get the sky sun and moon
  const body = document.querySelector('div.orb') ? null : make('sky-body');
  if (body) sky.append(body);
  document.body.prepend(sky);

  function place() {
    if (!body) return;
    const d = new Date(), t = d.getHours() + d.getMinutes() / 60, dark = root.dataset.theme === 'dark';
    const p = Math.min(1, Math.max(0, dark ? ((t - 18 + 24) % 24) / 12 : (t - 6) / 14));
    body.style.left = (6 + 80 * p) + '%';
    body.style.top = (86 - 64 * Math.sin(Math.PI * p)) + 'px';
    body.style.opacity = p <= 0 || p >= 1 ? .22 : .55;
  }
  place(); setInterval(place, 60000);
  new MutationObserver(() => { syncMeta(); place(); }).observe(root, {attributes: true, attributeFilter: ['data-theme']});

  // A shooting star now and then, at night
  if (!reduced) (function next() {
    setTimeout(() => {
      if (root.dataset.theme === 'dark' && !document.hidden) {
        shoot.style.cssText = `top:${5 + Math.random() * 30}%;left:${5 + Math.random() * 50}%`;
        shoot.classList.remove('go'); void shoot.offsetWidth; shoot.classList.add('go');
      }
      next();
    }, 18000 + Math.random() * 22000);
  })();

  // ---------- Theme change: a circle of the new sky grows out of the button ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('#theme');
    if (!b || reduced || !document.startViewTransition || !b.onclick) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('wiping');
    const vt = document.startViewTransition(() => { b.onclick.call(b); });
    vt.ready.then(() => root.animate(
      {clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`]},
      {duration: 750, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)'})).catch(() => {});
    vt.finished.finally(() => root.classList.remove('wiping'));
  }, true);

  // ---------- Cursor glow and card tilt (mouse devices only) ----------
  if (matchMedia('(hover: hover)').matches && !reduced) {
    addEventListener('pointermove', e => {
      const el = e.target.closest && e.target.closest('.card, .box, .task, .lb, .item');
      if (!el) return;
      const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
      if (el.classList.contains('box')) { el.style.setProperty('--ry', ((px - .5) * 10) + 'deg'); el.style.setProperty('--rx', (-(py - .5) * 10) + 'deg'); }
    }, {passive: true});
    addEventListener('pointerout', e => {
      const el = e.target.closest && e.target.closest('.box');
      if (el && !el.contains(e.relatedTarget)) { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); }
    });
  }

  // Quiet footer line
  const f = make('footer', 'footer'); f.className = 'foot'; f.textContent = 'Daybreak · small steps, every day';
  document.body.append(f);
})();
