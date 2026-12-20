// Préréglages de rendu : un clic règle la couleur, la lumière, le relief EDL, la brume, le fond et les classes affichées.
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { setControl } from './settings.js';
import { bareTerrain } from './terrain.js';

const BASE = { 'a3-light': false, 'a3-light-az': 315, 'a3-light-el': 45, 'a3-ambient': 0.45, 'a3-bg': 'gradient', 'a3-bright': 1, 'a3-contrast': 1, 'a3-sat': 1, 'a3-gamma': 1, 'a3-vegz': 1, 'a3-bldz': 1, 'a3-dof': 0, 'edl-on': true, 'edl-strength': 0.5, fog: 0.3, 'a3-shape': 'round' };
export const PRESETS = {
  default: { label: 'Par défaut', color: 'class', bare: false },
  relief: { label: 'Relief', color: 'height', bare: false, 'a3-light': true, 'a3-light-el': 35, 'a3-ambient': 0.4, 'edl-strength': 0.8, fog: 0.15 },
  vegetation: { label: 'Végétation', color: 'agl', bare: false, 'a3-vegz': 1.4, 'edl-strength': 0.7, fog: 0.25, 'a3-sat': 1.2 },
  archeo: { label: 'Archéologie', color: 'height', bare: true, 'a3-light': true, 'a3-light-az': 315, 'a3-light-el': 16, 'a3-ambient': 0.25, 'edl-strength': 0.9, fog: 0, 'a3-contrast': 1.2 },
  night: { label: 'Nuit', color: 'intensity', bare: false, 'a3-bright': 0.85, 'a3-contrast': 1.15, 'a3-sat': 0.7, fog: 0.5, 'a3-bg': 'solid', 'edl-strength': 0.7 },
  maquette: { label: 'Maquette', color: 'maquette', bare: false, 'a3-light': true, 'a3-light-az': 300, 'a3-light-el': 42, 'a3-ambient': 0.6, 'edl-strength': 0.5, fog: 0, 'a3-bg': 'solid' },
};

export function applyPreset(id) {
  const p = PRESETS[id]; if (!p || !state.store) return;
  const set = { ...BASE, ...p }; delete set.label; delete set.bare;
  for (const [k, v] of Object.entries(set)) if (k !== 'color') setControl(k, v);
  if (id === 'maquette' || id === 'night') { const bg = $('a3-bgcolor'); if (bg) setControl('a3-bgcolor', id === 'night' ? '#05070d' : '#eef0f3'); }
  else if ($('a3-bg').value === 'solid') setControl('a3-bg', 'gradient');
  setControl('color', set.color ?? p.color);
  setControl('color', p.color);
  if (p.bare) bareTerrain(); else if (state.hidden.size) { state.hidden.clear(); hooks.classesChanged(); hooks.render(); }
}

export function initPresets() {
  const sel = $('preset');
  for (const [id, p] of Object.entries(PRESETS)) sel.append(new Option(p.label, id));
  $('preset-go').onclick = () => applyPreset(sel.value);
}
