// Boussole (carte et vue 3D) : une aiguille rouge qui indique seulement le nord ; un clic remet le nord en haut.

// onClick : action du clic ; hint : conseil ajouté à l'infobulle quand le nord est en haut. Renvoie { el, set(rot) } (rot = angle du nord par rapport au haut de l'écran, en degrés, sens horaire : −cap).
export function makeCompass(onClick, hint = '') {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'compass'; b.setAttribute('aria-label', 'Boussole');
  b.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true">
    <g class="dial"><circle cx="32" cy="32" r="29" class="ring"/>
      <path d="M32 15 L38.5 36 L32 31.5 L25.5 36 Z" class="north"/>
      <circle cx="32" cy="32" r="2.4" class="hub"/>
      <text x="32" y="12" class="ltr n">N</text></g></svg>`;
  const dial = b.querySelector('.dial');
  b.onclick = onClick;
  return {
    el: b,
    set(rot) {
      const cap = (((-rot) % 360) + 360) % 360, north = cap < 0.5 || cap > 359.5;
      dial.style.transform = `rotate(${rot}deg)`;
      b.title = north ? `Nord en haut${hint ? ' — ' + hint : ''}` : `Cap ${Math.round(cap)}° — clique pour remettre le nord en haut`;
    },
  };
}
