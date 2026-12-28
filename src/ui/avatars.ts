/**
 * Player looks: a bold colour and a little picture, which goes with the theme: Christmas ones
 * here, game night and New Year's ones in looks.ts, and office hardware for the older games. All drawn here as inline SVG (no
 * image files). There are 18 colours, so 18 players can always be told apart.
 */
import { esc } from './dom';
import { MIDNIGHT, PARTY } from './looks';

export const COLORS = ['#ff4d6d', '#ffb703', '#3ddc97', '#4cc9f0', '#b388ff', '#ff8c42', '#f15bb5', '#a3e635', '#f4efe6', '#5b8cff', '#ffe45c', '#c9a27a', '#1fb5ad', '#ffb3a7', '#c65fe0', '#9fb3c8', '#7ee0ff', '#d9f99d'];
export const LOOK_NAMES = ['Monitor', 'Floppy', 'Server', 'Mouse', 'Router', 'Printer', 'Laptop', 'Bug'];

const INK = '#120c2c';
// Each icon is drawn on a 64×64 grid, in ink on top of the player's colour.
const ICONS: string[] = [
  // Monitor
  `<rect x="12" y="15" width="40" height="27" rx="4" fill="${INK}"/><rect x="16" y="19" width="32" height="19" rx="2" fill="#fff" opacity=".9"/><rect x="28" y="42" width="8" height="6" fill="${INK}"/><rect x="21" y="47" width="22" height="4" rx="2" fill="${INK}"/><circle cx="26" cy="27" r="2.4" fill="${INK}"/><circle cx="38" cy="27" r="2.4" fill="${INK}"/><path d="M26 32q6 4 12 0" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  // Floppy disk
  `<path d="M14 14h30l8 8v28a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V16a2 2 0 0 1 2-2z" fill="${INK}"/><rect x="21" y="14" width="20" height="12" fill="#fff" opacity=".9"/><rect x="35" y="16" width="4" height="8" fill="${INK}"/><rect x="18" y="33" width="28" height="16" rx="2" fill="#fff" opacity=".9"/><path d="M22 39h20M22 44h14" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
  // Server tower
  `<rect x="18" y="9" width="28" height="46" rx="4" fill="${INK}"/><rect x="22" y="14" width="20" height="7" rx="1.5" fill="#fff" opacity=".9"/><rect x="22" y="25" width="20" height="7" rx="1.5" fill="#fff" opacity=".9"/><rect x="22" y="36" width="20" height="7" rx="1.5" fill="#fff" opacity=".9"/><circle cx="38" cy="17.5" r="1.8" fill="#3ddc97"/><circle cx="38" cy="28.5" r="1.8" fill="#3ddc97"/><circle cx="38" cy="39.5" r="1.8" fill="#ff4d6d"/>`,
  // Mouse
  `<rect x="19" y="14" width="26" height="40" rx="13" fill="${INK}"/><path d="M32 14v14" stroke="#fff" stroke-width="2.4" opacity=".9"/><rect x="30" y="19" width="4" height="7" rx="2" fill="#fff" opacity=".9"/><path d="M32 14C32 8 40 8 44 6" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  // Router
  `<rect x="10" y="32" width="44" height="16" rx="4" fill="${INK}"/><path d="M18 32l-4-18M46 32l4-18" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/><circle cx="18" cy="40" r="2.2" fill="#3ddc97"/><circle cx="25" cy="40" r="2.2" fill="#3ddc97"/><circle cx="32" cy="40" r="2.2" fill="#ffb703"/><path d="M26 22a9 9 0 0 1 12 0M22 17a15 15 0 0 1 20 0" stroke="${INK}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
  // Printer
  `<rect x="20" y="10" width="24" height="14" fill="#fff" stroke="${INK}" stroke-width="3"/><rect x="10" y="24" width="44" height="20" rx="4" fill="${INK}"/><rect x="18" y="38" width="28" height="16" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M23 44h18M23 49h12" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/><circle cx="47" cy="30" r="2.2" fill="#ffb703"/>`,
  // Laptop
  `<rect x="15" y="14" width="34" height="24" rx="3" fill="${INK}"/><rect x="19" y="18" width="26" height="16" rx="1.5" fill="#fff" opacity=".9"/><path d="M8 42h48l-4 7H12z" fill="${INK}"/><path d="M27 26l3 3 7-7" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  // Bug
  `<ellipse cx="32" cy="36" rx="13" ry="16" fill="${INK}"/><circle cx="32" cy="18" r="7" fill="${INK}"/><path d="M32 22v30" stroke="#fff" stroke-width="2" opacity=".8"/><path d="M19 30l-9-4M19 38H9M19 46l-8 5M45 30l9-4M45 38h10M45 46l8 5M28 12l-4-5M36 12l4-5" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><circle cx="29" cy="17" r="1.6" fill="#fff"/><circle cx="35" cy="17" r="1.6" fill="#fff"/>`,
];

export const FESTIVE_NAMES = ['Snowman', 'Christmas tree', 'Santa', 'Reindeer', 'Gingerbread man', 'Penguin', 'Holly', 'Present', 'Candy cane', 'Star', 'Stocking', 'Bauble', 'Bell', 'Hot chocolate', 'Snowflake', 'Wreath', 'Candle', 'Mitten'];

// The Christmas set: full-colour, with ink outlines so each reads at small sizes on any background.
const line = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`;
const dot = (x: number, y: number, r = 2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/>`;
const smile = (x: number, y: number, w = 4) => `<path d="M${x - w} ${y}q${w} ${w} ${w * 2} 0" fill="none" ${line}/>`;
const FESTIVE: string[] = [
  // Snowman
  `<circle cx="32" cy="43" r="13" fill="#fff" ${line}/><circle cx="32" cy="25" r="10" fill="#fff" ${line}/><path d="M21 17h22M25 17V8h14v9" fill="${INK}" ${line}/>${dot(28, 23)}${dot(36, 23)}<path d="M32 26l8 2.5-8 1.5z" fill="#ff8c1a"/>${dot(32, 41)}${dot(32, 48)}`,
  // Christmas tree
  `<rect x="28" y="47" width="8" height="8" fill="#8a4b22" ${line}/><path d="M32 9L20 25h6L16 37h6L12 48h40L42 37h6L38 25h6z" fill="#1f8a4c" ${line}/><circle cx="29" cy="28" r="2.6" fill="#ff3b4e"/><circle cx="36" cy="35" r="2.6" fill="#fff"/><circle cx="25" cy="42" r="2.6" fill="#ffe45c"/><circle cx="41" cy="43" r="2.6" fill="#ff3b4e"/><circle cx="32" cy="10" r="4" fill="#ffe45c" ${line}/>`,
  // Santa
  `<path d="M16 32c0 14 7 23 16 23s16-9 16-23z" fill="#fff" ${line}/><path d="M20 28h24v7c0 5-5 8-12 8s-12-3-12-8z" fill="#ffd2b0"/><path d="M16 27C18 13 30 7 41 10c7 2 10 8 10 14l-5 3z" fill="#e0303c" ${line}/><rect x="13" y="24" width="38" height="7" rx="3.5" fill="#fff" ${line}/><circle cx="51" cy="24" r="4.5" fill="#fff" ${line}/>${dot(27, 35)}${dot(37, 35)}<circle cx="32" cy="39" r="2.6" fill="#ff7b7b"/><path d="M27.5 43q4.5 4 9 0" fill="none" ${line}/>`,
  // Reindeer
  `<path d="M24 22C15 21 13 15 14 8M15 16l-6-3M40 22c9-1 11-7 10-14M49 16l6-3" fill="none" stroke="#5b3216" stroke-width="4" stroke-linecap="round"/><path d="M18 29l-8-3 5 9zM46 29l8-3-5 9z" fill="#a8682f" ${line}/><path d="M32 20c-9 0-14 6-13 14 1 6 4 8 5 14 1 5 4 7 8 7s7-2 8-7c1-6 4-8 5-14 1-8-4-14-13-14z" fill="#a8682f" ${line}/>${dot(26, 34, 2.4)}${dot(38, 34, 2.4)}<circle cx="32" cy="46" r="5.5" fill="#ff2f45" ${line}/>`,
  // Gingerbread man
  `<path d="M32 8a10 10 0 0 0-7 17h-9a5 5 0 0 0 0 10h8l-6 14a5 5 0 0 0 9 4l5-9 5 9a5 5 0 0 0 9-4l-6-14h8a5 5 0 0 0 0-10h-9a10 10 0 0 0-7-17z" fill="#b8692e" ${line}/>${dot(28.5, 17)}${dot(35.5, 17)}${smile(32, 21, 3)}<circle cx="32" cy="31" r="2.2" fill="#fff"/><circle cx="32" cy="38" r="2.2" fill="#fff"/><path d="M15 28v4M49 28v4M21 48l5 2M43 48l-5 2" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
  // Penguin
  `<path d="M22 53l-5 3h12zM42 53l5 3H35z" fill="#ffb703" ${line}/><path d="M32 9c-10 0-14 8-14 18L12 41l7-2c0 9 5 15 13 15s13-6 13-15l7 2-6-14c0-10-4-18-14-18z" fill="#1c2440" ${line}/><path d="M32 18c-7-5-11 2-9 9 1 4-1 8-1 12 0 8 4 12 10 12s10-4 10-12c0-4-2-8-1-12 2-7-2-14-9-9z" fill="#fff"/>${dot(28, 23)}${dot(36, 23)}<path d="M28 27h8l-4 5z" fill="#ff8c1a"/><path d="M20 35q12 5 24 0v5q-12 5-24 0z" fill="#e0303c"/><path d="M38 39l3 10h-6l-1-9z" fill="#e0303c"/>`,
  // Holly
  `<path d="M31 32C25 33 24 28 19 30c0-4-5-4-8-8 5-2 6-6 10-5 1-4 6-3 9-7 0 6 5 7 3 11 3 3 0 7-2 11z" fill="#1f8a4c" ${line}/><path d="M33 32c6 1 7-4 12-2 0-4 5-4 8-8-5-2-6-6-10-5-1-4-4-3-7-6 0 6-4 6-3 10-3 3-2 7 0 11z" fill="#2aa85f" ${line}/><circle cx="25" cy="38" r="7" fill="#e0303c" ${line}/><circle cx="39" cy="38" r="7" fill="#e0303c" ${line}/><circle cx="32" cy="48" r="7" fill="#e0303c" ${line}/><circle cx="23" cy="36" r="1.8" fill="#fff"/><circle cx="37" cy="36" r="1.8" fill="#fff"/><circle cx="30" cy="46" r="1.8" fill="#fff"/>`,
  // Present
  `<path d="M32 20C22 20 18 9 25 9c5 0 7 7 7 11zM32 20c10 0 14-11 7-11-5 0-7 7-7 11z" fill="#ffd23f" ${line}/><rect x="15" y="29" width="34" height="24" rx="2" fill="#e0303c" ${line}/><rect x="11" y="20" width="42" height="10" rx="2" fill="#e0303c" ${line}/><path d="M28 20h8v33h-8z" fill="#ffd23f" ${line}/>`,
  // Candy cane
  `<path d="M24 54V24a10 10 0 0 1 20 0v4" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M24 54V24a10 10 0 0 1 20 0v4" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><path d="M24 54V24a10 10 0 0 1 20 0v4" fill="none" stroke="#e0303c" stroke-width="8" stroke-dasharray="6 6"/>`,
  // Star
  `<path d="M32 8l7 15 16 2-12 11 3 17-14-8-14 8 3-17L9 25l16-2z" fill="#ffd23f" ${line}/>${dot(27, 30)}${dot(37, 30)}${smile(32, 35)}`,
  // Stocking
  `<path d="M24 20v17c-3 4-11 5-11 11 0 5 4 7 8 7 9 0 22-6 22-16V20z" fill="#e0303c" ${line}/><path d="M13 48c0 5 4 7 8 7l3-1c0-6-3-9-8-10-2 1-3 2-3 4zM43 34c-6 0-8 5-5 13 3-2 5-5 5-8z" fill="#fff" ${line}/><rect x="20" y="10" width="27" height="12" rx="4" fill="#fff" ${line}/>`,
  // Bauble
  `<path d="M32 6a4 4 0 0 1 0 8" fill="none" ${line}/><rect x="27" y="12" width="10" height="7" rx="1.5" fill="#ffd23f" ${line}/><circle cx="32" cy="37" r="18" fill="#2f62d9" ${line}/><path d="M15 33l6 5 6-5 5 5 5-5 6 5 6-5v7q-17 6-34 0z" fill="#fff"/><circle cx="25" cy="26" r="2.6" fill="#fff" opacity=".8"/>`,
  // Bell
  `<circle cx="32" cy="50" r="5" fill="#b3261e" ${line}/><path d="M32 13c-9 0-13 7-13 16 0 9-2 12-6 17h38c-4-5-6-8-6-17 0-9-4-16-13-16z" fill="#ffd23f" ${line}/><path d="M19 36h26" ${line}/><path d="M32 15c-9-1-15-1-13-6 2-4 10 0 13 6zM32 15c9-1 15-1 13-6-2-4-10 0-13 6z" fill="#e0303c" ${line}/>`,
  // Hot chocolate
  `<path d="M44 30h4a7 7 0 0 1 0 14h-5" fill="none" stroke="${INK}" stroke-width="8"/><path d="M44 30h4a7 7 0 0 1 0 14h-5" fill="none" stroke="#e0303c" stroke-width="3.6"/><path d="M14 25h31v21a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8z" fill="#e0303c" ${line}/><ellipse cx="29.5" cy="25" rx="15.5" ry="5" fill="#5b2e14" ${line}/><rect x="20" y="18" width="9" height="8" rx="2.5" fill="#fff" ${line}/><rect x="30" y="19" width="9" height="8" rx="2.5" fill="#fff" ${line}/><path d="M29.5 34l2 4 4.5.6-3.300 3 .9 4.400-4.100-2.200-4.100 2.200.9-4.400-3.300-3 4.5-.6z" fill="#fff"/><path d="M24 13q-3-3 0-6M35 13q-3-3 0-6" fill="none" ${line}/>`,
  // Snowflake
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M32 10v44M13 21l38 22M51 21L13 43M26 13l6 6 6-6M26 51l6-6 6 6M13 29l8-3-2-8M51 35l-8 3 2 8M51 29l-8-3 2-8M13 35l8 3-2 8" stroke="${INK}" stroke-width="8"/><path d="M32 10v44M13 21l38 22M51 21L13 43M26 13l6 6 6-6M26 51l6-6 6 6M13 29l8-3-2-8M51 35l-8 3 2 8M51 29l-8-3 2-8M13 35l8 3-2 8" stroke="#fff" stroke-width="3.8"/></g>`,
  // Wreath
  `<circle cx="32" cy="30" r="16" fill="none" stroke="${INK}" stroke-width="14"/><circle cx="32" cy="30" r="16" fill="none" stroke="#1f8a4c" stroke-width="9"/><circle cx="32" cy="30" r="16" fill="none" stroke="#46c37b" stroke-width="3" stroke-dasharray="3 5"/><circle cx="20" cy="20" r="2.8" fill="#ff3b4e"/><circle cx="44" cy="20" r="2.8" fill="#ff3b4e"/><circle cx="16" cy="33" r="2.8" fill="#ffe45c"/><circle cx="48" cy="33" r="2.8" fill="#ffe45c"/><circle cx="32" cy="14" r="2.8" fill="#ffe45c"/><path d="M32 46l-11-6v12zM32 46l11-6v12zM30 47l-4 10M34 47l4 10" fill="#e0303c" ${line}/><circle cx="32" cy="46" r="3.5" fill="#e0303c" ${line}/>`,
  // Candle
  `<path d="M32 7c6 7 7 10 7 13a7 7 0 0 1-14 0c0-3 1-6 7-13z" fill="#ffb703" ${line}/><rect x="25" y="27" width="14" height="22" rx="2" fill="#fff" ${line}/><path d="M25 34l14-4M25 42l14-4" stroke="#e0303c" stroke-width="3.4"/><path d="M15 48h34l-4 8H19z" fill="#1f8a4c" ${line}/><circle cx="22" cy="50" r="3" fill="#e0303c"/><circle cx="42" cy="50" r="3" fill="#e0303c"/>`,
  // Mitten
  `<path d="M22 40V20a10 10 0 0 1 20 0v8c2-4 9-5 10 0 1 4-5 7-8 12z" fill="#e0303c" ${line}/><path d="M25 27l4 4 4-4 4 4 4-4" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><rect x="18" y="39" width="29" height="14" rx="5" fill="#fff" ${line}/>`,
];

/** Which set avatar() draws. ui/festive.ts switches it along with the rest of the page. */
export type IconSet = 'office' | 'festive' | 'party' | 'midnight';
const zip = (names: string[], art: string[]): Array<[string, string]> => names.map((n, i) => [n, art[i]]);
const SETS: Record<IconSet, Array<[string, string]>> = { office: zip(LOOK_NAMES, ICONS), festive: zip(FESTIVE_NAMES, FESTIVE), party: PARTY, midnight: MIDNIGHT };
let set: IconSet = 'office';
export function useIcons(which: IconSet): void {
  set = which;
}

export function color(look: number): string {
  return COLORS[((look % COLORS.length) + COLORS.length) % COLORS.length];
}

/** Round avatar badge as an SVG string. */
export function avatar(look: number, size = 64, title = ''): string {
  const icons = SETS[set];
  const [name, art] = icons[((look % icons.length) + icons.length) % icons.length];
  return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${esc(title || name)}"><circle cx="32" cy="32" r="31" fill="${color(look)}"/>${art}</svg>`;
}
