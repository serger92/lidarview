// Eye-Dome Lighting (EDL) : assombrit les pixels situés derrière un bord, ce qui fait ressortir le relief d'un nuage de points.
// La même passe ajoute une brume de profondeur (les points lointains se fondent dans la couleur de l'horizon).
//
// deck.gl ne donne pas accès à la profondeur dans ses effets de post-traitement. On lui fait donc rendre la scène dans un
// tampon externe (prop `_framebuffer`) qui possède une texture de profondeur échantillonnable, puis on applique nous-mêmes
// la passe EDL sur le canvas (avec la passe d'écran de deck.gl) juste après chaque rendu.
import { PostProcessEffect } from 'deck.gl';
import { $ } from './util.js';
import { state } from './state.js';
import { adv } from './adv.js';

const edlModule = {
  name: 'edl',
  uniformTypes: { radius: 'f32', strength: 'f32', projC: 'f32', projD: 'f32', ortho: 'f32', fog: 'f32', fogNear: 'f32', fogFar: 'f32', dofFocus: 'f32', dofAmount: 'f32', pad0: 'f32', pad1: 'f32', fogColor: 'vec3<f32>' },
  getUniforms: (p) => p && ({
    radius: p.radius, strength: p.strength, projC: p.projC, projD: p.projD, ortho: p.ortho, fog: p.fog, fogNear: p.fogNear, fogFar: p.fogFar, dofFocus: p.dofFocus, dofAmount: p.dofAmount, pad0: 0, pad1: 0, fogColor: p.fogColor,
    edl_uDepth: p.depthTexture, edl_uColor: p.colorTexture,
  }),
  fs: `\
uniform edlUniforms {
  float radius;
  float strength;
  float projC;
  float projD;
  float ortho;
  float fog;
  float fogNear;
  float fogFar;
  float dofFocus;
  float dofAmount;
  float pad0;
  float pad1;
  vec3 fogColor;
} edl;
uniform sampler2D edl_uDepth;
uniform sampler2D edl_uColor;

// distance à la caméra reconstruite depuis la profondeur matérielle (les unités s'annulent dans la différence de logarithmes)
float edl_linear(float d) {
  float ndc = d * 2.0 - 1.0;
  return edl.ortho > 0.5 ? abs((ndc - edl.projD) / edl.projC) : abs(edl.projD / (ndc + edl.projC));
}

vec4 edl_filterColor_ext(vec4 color, vec2 texSize, vec2 uv) {
  float d0 = texture(edl_uDepth, uv).r;
  if (d0 >= 1.0) return color; // fond : rien à ombrer
  if (edl.dofAmount > 0.0) { // profondeur de champ : flou d'un disque de 12 échantillons, d'autant plus large qu'on s'écarte du plan net
    float coc = clamp(abs(edl.dofFocus / max(edl_linear(d0), 1e-4) - 1.0), 0.0, 1.0) * edl.dofAmount;
    if (coc > 0.4) {
      vec3 acc = color.rgb;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.399963, r = sqrt((float(i) + 0.5) / 12.0) * coc;
        acc += texture(edl_uColor, uv + vec2(cos(a), sin(a)) * r / texSize).rgb;
      }
      color = vec4(acc / 13.0, color.a);
    }
  }
  float z0 = log2(max(edl_linear(d0), 1e-4));
  vec2 px = edl.radius / texSize;
  vec2 offs[4] = vec2[4](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float dn = texture(edl_uDepth, uv + px * offs[i]).r;
    if (dn < 1.0) sum += max(0.0, z0 - log2(max(edl_linear(dn), 1e-4))); // voisin plus proche : on est derrière un bord
  }
  float shade = exp(-(sum / 4.0) * 300.0 * edl.strength);
  float f = edl.fog * smoothstep(edl.fogNear, edl.fogFar, edl_linear(d0)); // brume : plus on est loin, plus on se fond dans l'horizon
  return vec4(mix(color.rgb * shade, edl.fogColor, f), color.a);
}
`,
  passes: [{ filter: true }],
};

let device = null, effect = null, fb = null, depthTex = null, active = false;

function createTarget() {
  const [w, h] = device.getDefaultCanvasContext().getDrawingBufferSize();
  const colorTex = device.createTexture({ id: 'edl-color', format: 'rgba8unorm', width: w, height: h, sampler: { minFilter: 'linear', magFilter: 'linear' } });
  let lastErr;
  for (const format of ['depth24plus', 'depth32float']) {
    try {
      depthTex = device.createTexture({ id: 'edl-depth', format, width: w, height: h, sampler: { minFilter: 'nearest', magFilter: 'nearest' } });
      fb = device.createFramebuffer({ id: 'edl-fb', colorAttachments: [colorTex], depthStencilAttachment: depthTex });
      return;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Appelé quand le périphérique WebGL de deck.gl est prêt
export function initEdl(dev) {
  device = dev;
  try {
    createTarget();
    effect = new PostProcessEffect(edlModule, { radius: 1.4, strength: 0.5, projC: 0, projD: 0, ortho: 0, fog: 0, fogNear: 1, fogFar: 2, dofFocus: 1, dofAmount: 0, fogColor: [0.9, 0.9, 0.95], depthTexture: depthTex, colorTexture: fb.colorAttachments[0].texture });
    effect.setup({ device, deck: state.deck });
    syncEdl();
  } catch (e) {
    console.warn('EDL indisponible :', e);
    disable('EDL indisponible sur ce navigateur');
  }
}

function disable(msg) {
  active = false;
  state.deck?.setProps({ _framebuffer: null });
  $('edl-on').checked = false; $('edl-on').disabled = true; $('edl-strength').disabled = true; $('fog').value = 0; $('fog').disabled = true;
  if (msg) $('edl-on').title = msg;
}

// Le tampon de profondeur sert à l'EDL et à la brume : on l'active si l'un des deux est demandé
export function syncEdl() {
  if (!effect || !state.deck) return;
  const on = $('edl-on').checked || +$('fog').value > 0 || adv.dof > 0;
  active = on;
  $('edl-strength').disabled = !$('edl-on').checked;
  state.deck.setProps({ _framebuffer: on ? fb : null }); // sans EDL, deck.gl dessine directement sur le canvas
  state.deck.redraw('edl');
}

// Couleur de l'horizon (variable CSS du thème) en composantes 0–1
function skyColor() {
  const hex = getComputedStyle(document.documentElement).getPropertyValue('--sky-bottom').trim().replace('#', '');
  const n = parseInt(hex.length === 3 ? hex.replace(/./g, '$&$&') : hex, 16);
  return Number.isNaN(n) ? [0.9, 0.9, 0.95] : [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Distances (dans les unités de la matrice de projection) où la brume commence et où elle est complète : relatives à la distance de la cible
function fogRange(vp) {
  const t = state.deck.viewManager.getViewState().target, M = vp.viewMatrix;
  const e = Math.abs(M[2] * t[0] + M[6] * t[1] + M[10] * t[2] + M[14]) || 1;
  return [e * 0.9, e * 2.4];
}

// Distance du plan net : celle de la cible de la vue, multipliée par le réglage
function fogFocus(vp) { return fogRange(vp)[0] / 0.9 * adv.dofFocus; }

// Avant le rendu : le tampon suit la taille du canvas
export function edlBeforeRender() {
  if (!active) return;
  const [w, h] = device.getDefaultCanvasContext().getDrawingBufferSize();
  if (fb.width !== w || fb.height !== h) fb.resize([w, h]);
}

// Après le rendu : passe EDL du tampon vers le canvas
export const frames = { n: 0 }; // images rendues (compteur d'images par seconde des options avancées)
export function edlAfterRender() {
  frames.n++;
  if (!active) return;
  try {
    const vp = state.deck.getViewports()[0];
    if (!vp) return;
    const P = vp.projectionMatrix;
    const fog = +$('fog').value, [near, far] = fogRange(vp);
    effect.setProps({
      radius: adv.edlRadius, dofFocus: fogFocus(vp), dofAmount: adv.dof, strength: $('edl-on').checked ? +$('edl-strength').value : 0, projC: P[10], projD: P[14], ortho: P[15] === 1 ? 1 : 0,
      fog, fogNear: near, fogFar: far, fogColor: skyColor(),
      depthTexture: fb.depthStencilAttachment.texture, colorTexture: fb.colorAttachments[0].texture,
    });
    effect.postRender({ inputBuffer: fb, swapBuffer: fb, target: device.getDefaultCanvasContext().getCurrentFramebuffer(), clearCanvas: true });
  } catch (e) {
    console.warn('EDL désactivé après une erreur :', e);
    disable('EDL désactivé après une erreur de rendu');
  }
}
