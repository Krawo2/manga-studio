// Bildbetrachter: Tippen auf ein Bild zeigt es groß.
// Erneut tippen = hineinzoomen (dann verschieben), wischen/Pfeile = nächstes Bild,
// ✕, Tippen daneben, Esc oder die Zurück-Taste am Handy = schließen.
const ZOOMABLE = '#main .thumb img, #main .preview svg, #main img.zoomable';

let box = null;
let items = [];
let index = 0;

function content(node) {
  if (node.tagName.toLowerCase() === 'img') {
    const img = document.createElement('img');
    img.src = node.currentSrc || node.src;
    img.alt = node.alt || '';
    return img;
  }
  const svg = node.cloneNode(true);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  return svg;
}

function show(i) {
  index = (i + items.length) % items.length;
  const stage = box.querySelector('.lb-stage');
  stage.classList.remove('zoomed');
  stage.replaceChildren(content(items[index]));
  stage.scrollTo(0, 0);
  box.querySelector('.lb-count').textContent = items.length > 1 ? `${index + 1} / ${items.length}` : '';
  box.querySelectorAll('.lb-nav').forEach((b) => { b.hidden = items.length < 2; });
}

function close(fromHistory = false) {
  if (!box) return;
  box.remove();
  box = null;
  document.body.classList.remove('lb-open');
  if (!fromHistory && history.state?.lightbox) history.back();
}

function open(node) {
  items = [...document.querySelectorAll(ZOOMABLE)].filter((n) => n.tagName.toLowerCase() === 'svg' || n.getAttribute('src'));
  if (!items.includes(node)) items = [node];
  const btn = (cls, label, text, onClick) => {
    const b = document.createElement('button');
    b.className = cls;
    b.setAttribute('aria-label', label);
    b.textContent = text;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  };
  box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Bild groß');
  const stage = document.createElement('div');
  stage.className = 'lb-stage';
  const count = document.createElement('span');
  count.className = 'lb-count';
  box.append(stage, count,
    btn('lb-close', 'Schließen', '✕', () => close()),
    btn('lb-nav lb-prev', 'Vorheriges Bild', '‹', () => show(index - 1)),
    btn('lb-nav lb-next', 'Nächstes Bild', '›', () => show(index + 1)));
  // Tippen aufs Bild: zoomen; Tippen daneben: schließen
  stage.addEventListener('click', (e) => {
    if (e.target === stage) return close();
    if (moved) return;
    const zoomed = stage.classList.toggle('zoomed');
    if (zoomed) {
      // an die angetippte Stelle zoomen
      const r = stage.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      requestAnimationFrame(() => stage.scrollTo(fx * stage.scrollWidth - r.width / 2, fy * stage.scrollHeight - r.height / 2));
    }
  });
  // Wischen zum Blättern (nur wenn nicht gezoomt)
  let x0 = null, y0 = null, moved = false;
  stage.addEventListener('touchstart', (e) => { moved = false; if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
  stage.addEventListener('touchmove', (e) => { if (x0 !== null && Math.abs(e.touches[0].clientX - x0) > 10) moved = true; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (x0 === null || stage.classList.contains('zoomed') || items.length < 2) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { show(index + (dx < 0 ? 1 : -1)); setTimeout(() => { moved = false; }, 50); }
    x0 = null;
  });
  document.body.append(box);
  document.body.classList.add('lb-open');
  history.pushState({ lightbox: true }, '');
  show(items.indexOf(node));
}

export function initLightbox() {
  document.addEventListener('click', (e) => {
    if (box) return;
    const node = e.target.closest(ZOOMABLE);
    if (!node) return;
    e.preventDefault();
    open(node);
  });
  document.addEventListener('keydown', (e) => {
    if (!box) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowRight') show(index + 1);
    if (e.key === 'ArrowLeft') show(index - 1);
  });
  window.addEventListener('popstate', () => close(true));
}
