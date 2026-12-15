import type { Hero } from './arenaData';

/** Original procedural hero art (no third-party characters). `stone` is driven by the CSS variable --stone (1 = statue, 0 = human). */

const hairPath = (h: Hero): string => {
  switch (h.hairStyle) {
    case 'long': return `<path d="M34 52 Q34 24 60 22 Q86 24 86 52 L90 92 L78 80 L78 50 Q60 40 42 50 L42 80 L30 92 Z" fill="${h.hair}"/>`;
    case 'spiky': return `<path d="M36 50 L38 26 L46 38 L52 18 L60 36 L68 18 L74 38 L82 26 L84 50 Q60 36 36 50Z" fill="${h.hair}"/>`;
    case 'bun': return `<circle cx="60" cy="16" r="10" fill="${h.hair}"/><path d="M36 52 Q36 26 60 26 Q84 26 84 52 Q60 38 36 52Z" fill="${h.hair}"/>`;
    case 'hood': return `<path d="M28 70 Q26 22 60 20 Q94 22 92 70 L82 60 Q60 34 38 60Z" fill="${h.outfit}" stroke="${h.accent}" stroke-width="1.5"/>`;
    default: return `<path d="M36 52 Q36 24 60 24 Q84 24 84 52 Q60 36 36 52Z" fill="${h.hair}"/>`;
  }
};

const CRACKS = `<g class="ar-cracks" fill="none" stroke="#2c2f2c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
<path d="M60 20 L56 40 L64 52 L58 66 L66 80"/><path d="M64 52 L78 58 L86 72"/><path d="M56 40 L44 46"/><path d="M58 66 L44 78 L40 96"/><path d="M30 104 L48 96 L62 108"/></g>`;

/** Head-and-shoulders portrait. */
export function heroPortrait(h: Hero): string {
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${h.name}">
<defs><linearGradient id="bg-${h.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${h.accent}" stop-opacity=".55"/><stop offset="1" stop-color="#0b1520"/></linearGradient></defs>
<rect width="120" height="120" fill="url(#bg-${h.id})"/>
<path d="M12 120 Q14 84 60 82 Q106 84 108 120Z" fill="${h.outfit}"/><path d="M44 84 L60 100 L76 84" fill="none" stroke="${h.accent}" stroke-width="3"/>
<rect x="52" y="66" width="16" height="20" rx="6" fill="${h.skin}"/>
<ellipse cx="60" cy="52" rx="23" ry="27" fill="${h.skin}"/>
${hairPath(h)}
<ellipse cx="51" cy="54" rx="2.6" ry="3.2" fill="#161616"/><ellipse cx="69" cy="54" rx="2.6" ry="3.2" fill="#161616"/>
<path d="M53 68 Q60 73 67 68" fill="none" stroke="#7a3f33" stroke-width="2" stroke-linecap="round"/>
${CRACKS}</svg>`;
}

/** Full-body stage figure. */
export function heroFigure(h: Hero): string {
  return `<svg viewBox="0 0 140 270" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${h.name}">
<ellipse cx="70" cy="262" rx="46" ry="7" fill="#000" opacity=".45"/>
<rect x="48" y="150" width="18" height="104" rx="8" fill="#2b2f3a"/><rect x="74" y="150" width="18" height="104" rx="8" fill="#2b2f3a"/>
<rect x="44" y="244" width="26" height="14" rx="6" fill="#1a1a1a"/><rect x="70" y="244" width="26" height="14" rx="6" fill="#1a1a1a"/>
<path d="M36 78 Q34 70 52 66 L88 66 Q106 70 104 78 L108 160 L32 160Z" fill="${h.outfit}"/>
<rect x="30" y="156" width="80" height="12" rx="5" fill="${h.accent}"/>
<rect x="18" y="76" width="16" height="84" rx="8" fill="${h.outfit}"/><rect x="106" y="76" width="16" height="84" rx="8" fill="${h.outfit}"/>
<circle cx="26" cy="166" r="8" fill="${h.skin}"/><circle cx="114" cy="166" r="8" fill="${h.skin}"/>
<rect x="62" y="52" width="16" height="18" rx="6" fill="${h.skin}"/>
<ellipse cx="70" cy="38" rx="22" ry="26" fill="${h.skin}"/>
<g transform="translate(10 -14)">${hairPath(h)}</g>
<ellipse cx="61" cy="40" rx="2.4" ry="3" fill="#161616"/><ellipse cx="79" cy="40" rx="2.4" ry="3" fill="#161616"/>
<path d="M63 54 Q70 59 77 54" fill="none" stroke="#7a3f33" stroke-width="2" stroke-linecap="round"/>
<g transform="translate(10 18) scale(.85)">${CRACKS}</g></svg>`;
}

/** Small original ember-fox companion. */
export function companionArt(accent: string): string {
  return `<svg viewBox="0 0 90 70" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<path d="M10 50 Q-2 30 18 22 Q24 38 30 46Z" fill="${accent}"/><ellipse cx="46" cy="46" rx="26" ry="16" fill="#e8e0d4"/>
<path d="M60 36 L66 14 L74 30 L82 14 L84 38 Q74 48 60 36Z" fill="${accent}"/><circle cx="70" cy="36" r="13" fill="#e8e0d4"/>
<circle cx="66" cy="34" r="2" fill="#111"/><circle cx="76" cy="34" r="2" fill="#111"/><path d="M69 40 L73 40 L71 43Z" fill="#111"/>
<rect x="30" y="56" width="7" height="12" rx="3" fill="#cfc6b8"/><rect x="54" y="56" width="7" height="12" rx="3" fill="#cfc6b8"/></svg>`;
}

/** SVG icons for touch controls and HUD (original strokes, 24x24, currentColor). */
export const ICONS: Readonly<Record<string, string>> = {
  jump: '<path d="M12 20V6M6 12l6-6 6 6" />',
  crouch: '<circle cx="12" cy="5" r="2.2"/><path d="M12 8v5l-4 3v4M12 13l4 3v4M8 11h8"/>',
  run: '<circle cx="14" cy="4.5" r="2.2"/><path d="M13 8l-3 4 3 3-1 5M10 12l-4 1M13 8l4 2 2 4M13 15l4 1"/>',
  fire: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  use: '<path d="M7 11V6a2 2 0 014 0v5m0-1V5a2 2 0 014 0v6m0-3a2 2 0 014 0v6a6 6 0 01-6 6h-2a6 6 0 01-5-3l-3-5a2 2 0 013-2l2 2"/>',
  view: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  hook: '<path d="M12 3v9a4 4 0 11-4-4"/><path d="M8 3h8"/>',
  tether: '<path d="M8 12a4 4 0 014-4h2M16 12a4 4 0 01-4 4h-2M9 12h6"/>',
  bag: '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 016 0v2"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  heal: '<path d="M12 5v14M5 12h14"/>',
  stone: '<path d="M12 3l7 4v6l-7 8-7-8V7z"/><path d="M12 3v7l5 3M12 10l-5 3"/>',
};

export function icon(name: string): string {
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}
