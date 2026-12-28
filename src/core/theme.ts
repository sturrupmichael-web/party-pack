/**
 * What the evening is dressed as. The host picks it from a drop-down in the lobby, and it changes
 * the look, the words, and the questions of the main games (Jeopardy, Family Feud and Loose
 * Letters) and Pictionary. The structure of the night is the same in all three.
 *
 * It lives in the room's settings. The TV and every phone copy it here before they draw
 * anything, and it only changes between games, so a running game never sees it move.
 */
export const THEMES = ['normal', 'christmas', 'newyear'] as const;
export type Theme = (typeof THEMES)[number];

/** What the drop-down says. */
export const THEME_LABELS: Record<Theme, string> = { normal: '🎲 Normal', christmas: '🎄 Christmas', newyear: '🎆 New Year’s' };

let now: Theme = 'normal';

export const theme = (): Theme => now;
export const setTheme = (t: Theme): void => void (now = t);
/** Whatever this theme's version of it is. */
export const themed = <T>(by: Record<Theme, T>): T => by[now];
/** Anything saved or sent by an older version, or not a theme at all, is Normal. */
export const asTheme = (x: unknown): Theme => (THEMES.includes(x as Theme) ? (x as Theme) : 'normal');

/** Gifts are for Christmas. The other evenings end by crowning a winner. */
export const hasGifts = (): boolean => now === 'christmas';
export const themeOptions = (on: Theme): string => THEMES.map((t) => `<option value="${t}" ${t === on ? 'selected' : ''}>${THEME_LABELS[t]}</option>`).join('');
