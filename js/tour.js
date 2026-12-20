// Visite guidée : on enregistre des positions de caméra, puis on les enchaîne en animation.
import { $ } from './util.js';
import { state } from './state.js';
import { getView, goToView } from './render.js';

let stops = []; // [{ id, name, view }]
let playing = 0; // jeton de lecture : 0 = à l'arrêt
let nextId = 1;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function render() {
  $('tour-list').replaceChildren(...stops.map((s, i) => {
    const row = document.createElement('div');
    row.className = 'place';
    const go = document.createElement('button');
    go.type = 'button'; go.className = 'place-main'; go.title = 'Aller à cette vue';
    const name = document.createElement('span'); name.className = 'place-name'; name.textContent = `${i + 1}. ${s.name}`;
    go.append(name); go.onclick = () => { stop(); goToView(s.view, 900); };
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'place-act'; del.title = 'Supprimer'; del.textContent = '✕';
    del.onclick = () => { stops = stops.filter((x) => x.id !== s.id); render(); };
    row.append(go, del);
    return row;
  }));
  $('tour-play').disabled = stops.length < 2 && !playing;
  $('tour-play').textContent = playing ? 'Arrêter' : 'Lecture';
  $('tour-empty').hidden = stops.length > 0;
}

function stop() { playing = 0; render(); }

async function play() {
  if (playing) { stop(); return; }
  if (stops.length < 2 || !state.store) return;
  const token = (playing = Date.now());
  render();
  const dur = +$('tour-speed').value * 1000;
  goToView(stops[0].view, 600); await sleep(700);
  do {
    for (let i = 1; i < stops.length && playing === token; i++) { goToView(stops[i].view, dur); await sleep(dur + 150); }
    if (playing === token && $('tour-loop').checked) { goToView(stops[0].view, dur); await sleep(dur + 150); }
  } while (playing === token && $('tour-loop').checked);
  if (playing === token) stop();
}

export function resetTour() { playing = 0; stops = []; render(); }
export const tourStops = () => stops.map((s) => ({ name: s.name, view: s.view }));
export function loadTour(list) { playing = 0; stops = (list || []).map((s) => ({ id: nextId++, name: s.name, view: s.view })); render(); }

export function initTour() {
  $('tour-add').onclick = () => { if (!state.store) return; stops.push({ id: nextId++, name: `Vue ${stops.length + 1}`, view: getView() }); render(); };
  $('tour-play').onclick = play;
  $('tour-clear').onclick = () => { stop(); stops = []; render(); };
  $('viewer').addEventListener('pointerdown', () => { if (playing) stop(); }); // un geste de l'utilisateur interrompt la visite
  render();
}
