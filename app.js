import { bikes } from './bikes.js';

const byId = id => document.getElementById(id);
const bikeButtons = [...document.querySelectorAll('button[data-bike]')];
const viewButtons = [...document.querySelectorAll('button[data-view]')];
const viewControls = document.querySelector('.view-controls');
const poster = byId('stage-poster');
const stage = poster.closest('.stage');
const canvas = byId('model-canvas');
const toggle = byId('load-model');
const status = byId('viewer-status');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let bikeId;
let mode;
let session = null;
let fade;
let fadeOnLoad = false;

function markPressed(buttons, key, value) {
  for (const button of buttons) {
    button.setAttribute('aria-pressed', String(button.dataset[key] === value));
  }
}

// Read the current image, not the outcome of an earlier request.
function syncPoster() {
  const missing = poster.complete && !poster.naturalWidth;
  poster.style.visibility = poster.complete ? '' : 'hidden';
  if (missing && mode !== 'ready') stage.dataset.poster = 'missing';
  else delete stage.dataset.poster;

  let message = missing ? 'Studio image unavailable.' : '';
  if (mode === 'loading') message = 'Loading 3D...';
  if (mode === 'ready') message = 'Drag to rotate. Pinch or scroll to zoom.';
  if (mode === 'error') message = missing ? 'Image and 3D unavailable.' : '3D unavailable.';
  if (status.textContent !== message) status.textContent = message;
}

poster.addEventListener('error', syncPoster);
poster.addEventListener('load', () => {
  syncPoster();
  if (!poster.complete || poster.currentSrc !== poster.src) return;
  if (fadeOnLoad && !poster.hidden && !reducedMotion.matches) {
    fade = poster.animate?.([{ opacity: 0.35 }, { opacity: 1 }], 170);
  }
  fadeOnLoad = false;
});
reducedMotion.addEventListener('change', () => fade?.cancel());

const labels = {
  poster: 'Explore in 3D',
  loading: 'Cancel',
  ready: 'Close 3D',
  error: 'Retry 3D',
};

function showMode(next) {
  mode = next;
  const ready = mode === 'ready';
  if (!ready && viewControls.contains(document.activeElement)) {
    toggle.focus({ preventScroll: true });
  }
  document.body.dataset.viewer = mode;
  toggle.textContent = labels[mode];
  toggle.setAttribute('aria-expanded', String(ready));
  canvas.hidden = !ready;
  canvas.tabIndex = ready ? 0 : -1;
  poster.hidden = ready;
  viewControls.hidden = !ready;
  for (const button of viewButtons) button.disabled = !ready;
  if (!ready) markPressed(viewButtons, 'view', 'three-quarter');
  syncPoster();
}

function closeViewer(next = 'poster') {
  const previous = session;
  session = null;
  showMode(next);
  previous?.viewer?.dispose();
}

function selectBike(id) {
  if (id === bikeId) return;
  fade?.cancel();
  fadeOnLoad = Boolean(bikeId);
  bikeId = id;
  document.body.dataset.bike = id;
  const bike = bikes[id];
  const number = byId('study-number');
  if (number) number.textContent = bike.index;
  const url = new URL(location.href);
  if (id === 'ducati') url.searchParams.delete('bike');
  else url.searchParams.set('bike',id);
  history.replaceState(null, '', url);
  document.title = 'MOTO50 — ' + bike.name;
  for (const field of ['name', 'line', 'category', 'index', 'story']) {
    byId('bike-' + field).textContent = bike[field];
  }
  markPressed(bikeButtons, 'bike', id);
  poster.alt = bike.posterAlt;
  const src = './' + id + '.webp';
  if (poster.getAttribute('src') !== src) poster.src = src;
  canvas.setAttribute('aria-label', 'Interactive 3D model of the ' + bike.name);
  closeViewer();
}

function selectView(name) {
  if (mode !== 'ready') return;
  try {
    session.viewer.setView(name);
    markPressed(viewButtons, 'view', name);
  } catch {
    closeViewer('error');
  }
}

async function openViewer() {
  // Object identity also distinguishes closing and reopening the same bike.
  const request = { id: bikeId };
  session = request;
  stage.style.setProperty('--loaded', '0%');
  showMode('loading');
  try {
    const { createViewer } = await import('./viewer.js');
    if (session !== request) return;
    const viewer = await createViewer(canvas);
    if (session !== request) {
      viewer.dispose();
      return;
    }
    request.viewer = viewer;
    let lastStep = -1;
    await viewer.load('./' + request.id + '.glb', percent => {
      if (request !== session) return;
      stage.style.setProperty('--loaded', percent + '%');
      if (Math.floor(percent / 5) === lastStep) return;
      lastStep = Math.floor(percent / 5);
      status.textContent = percent === 100 ? 'Preparing the scene…' : 'Loading 3D · ' + (5*lastStep) + '%';
    });
    if (session !== request) return;
    showMode('ready');
    selectView('three-quarter');
  } catch {
    if (session === request) closeViewer('error');
  }
}

toggle.setAttribute('aria-controls', canvas.id);
toggle.addEventListener('click', () => session ? closeViewer() : openViewer());
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  if (session) closeViewer('error');
});
document.addEventListener('keydown', event => {
  if (session && event.key === 'Escape' && !event.defaultPrevented) closeViewer();
});
window.addEventListener('pagehide', () => {
  if (session) closeViewer();
});

// Native buttons already support click, tap, Enter and Space.
function bindChoices(buttons, key, choose) {
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => choose(button.dataset[key]));
    button.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const count = buttons.length;
      const target = {
        ArrowRight: (index + 1) % count,
        ArrowLeft: (index + count - 1) % count,
        Home: 0,
        End: count - 1,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      buttons[target].focus();
      buttons[target].click();
    });
  });
}
bindChoices(bikeButtons, 'bike', selectBike);
bindChoices(viewButtons, 'view', selectView);

// Swipe still images only. In 3D, all gestures belong to the viewer.
let swipe;
stage.addEventListener('pointerdown', event => {
  swipe = null;
  if (event.pointerType !== 'touch' || !event.isPrimary || session || event.target.closest('button')) return;
  swipe = { pointer: event.pointerId, x: event.clientX, y: event.clientY, id: bikeId };
});
stage.addEventListener('pointercancel', () => { swipe = null; });
stage.addEventListener('pointerup', event => {
  const start = swipe;
  swipe = null;
  if (!start || session || start.id !== bikeId || event.pointerId !== start.pointer) return;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const index = bikeButtons.findIndex(button => button.dataset.bike === bikeId);
  const count = bikeButtons.length;
  bikeButtons[(index + (dx < 0 ? 1 : -1) + count) % count].click();
});

const requestedBike = new URLSearchParams(location.search).get('bike');
selectBike(Object.hasOwn(bikes, requestedBike) ? requestedBike : 'ducati');

for (const study of document.querySelectorAll('button[data-open]')) {
  study.addEventListener('click', () => {
    closeViewer();
    selectBike(study.dataset.open);
    toggle.focus({preventScroll:true});
    history.replaceState(null,'',location.pathname+location.search+'#showroom');
    byId('showroom').scrollIntoView({behavior:reducedMotion.matches?'instant':'smooth'});
  });
}
