/**
 * The game registry. To add a game: write its logic (core/game.ts GameLogic)
 * and views, then list it here. The picker shows just the games marked `featured`
 * until "Show more games" is switched on. Then come the other `isNew` ones (NEW label),
 * then the rest, each in the order listed.
 */
import type { GameModule } from '../core/game';
import { dialLogic } from './dial/logic';
import { dialViews } from './dial/views';
import { coverLogic } from './cover/logic';
import { coverViews } from './cover/views';
import { echoLogic } from './echo/logic';
import { echoViews } from './echo/views';
import { moleLogic } from './mole/logic';
import { moleViews } from './mole/views';
import { sauceLogic } from './sauce/logic';
import { sauceViews } from './sauce/views';
import { snackLogic } from './snack/logic';
import { snackViews } from './snack/views';
import { doodleLogic } from './doodle/logic';
import { doodleViews } from './doodle/views';
import { stockingLogic } from './stocking/logic';
import { stockingViews } from './stocking/views';
import { tumbleLogic } from './tumble/logic';
import { tumbleViews } from './tumble/views';
import { brainLogic } from './brain/logic';
import { brainViews } from './brain/views';
import { oddoneLogic } from './oddone/logic';
import { oddoneViews } from './oddone/views';
import { mostLogic } from './most/logic';
import { mostViews } from './most/views';
import { majorityLogic } from './majority/logic';
import { majorityViews } from './majority/views';
import { themed } from '../core/theme';
import { hallsLogic } from './halls/logic';
import { hallsViews } from './halls/views';
import { looseLogic } from './loose/logic';
import { looseViews } from './loose/views';
import { posterLogic } from './poster/logic';
import { posterViews } from './poster/views';
import { phishLogic } from './phish/logic';
import { phishViews } from './phish/views';
import { swatchLogic } from './swatch/logic';
import { swatchViews } from './swatch/views';

const LISTED: GameModule[] = [
  { logic: moleLogic, views: moleViews, accent: '#b388ff', icon: '🕵️', available: true },
  { logic: echoLogic, views: echoViews, accent: '#4cc9f0', icon: '🔊', available: true },
  { logic: dialLogic, views: dialViews, accent: '#ffb703', icon: '🎛️', available: true },
  { logic: swatchLogic, views: swatchViews, accent: '#f15bb5', icon: '🎨', available: true },
  { logic: coverLogic, views: coverViews, accent: '#3ddc97', icon: '🗂️', available: true },
  { logic: sauceLogic, views: sauceViews, accent: '#ff4d6d', icon: '🌶️', available: true },
  { logic: snackLogic, views: snackViews, accent: '#ff8c42', icon: '🍱', available: true },
  { logic: doodleLogic, views: doodleViews, accent: '#a3e635', icon: '✏️', available: true },
  { logic: tumbleLogic, views: tumbleViews, accent: '#4cc9f0', icon: '🎲', available: true },
  { logic: hallsLogic, views: hallsViews, get accent() { return themed({ normal: '#4cc9f0', christmas: '#3ddc97', newyear: '#ffd166' }); }, get icon() { return themed({ normal: '💡', christmas: '🔔', newyear: '🥂' }); }, available: true, isNew: true, featured: true, festive: 'pine' },
  { logic: stockingLogic, views: stockingViews, get accent() { return themed({ normal: '#ffb703', christmas: '#ff6b6b', newyear: '#ff7ab6' }); }, get icon() { return themed({ normal: '💬', christmas: '🧦', newyear: '🎈' }); }, available: true, isNew: true, featured: true, festive: 'pine' },
  { logic: looseLogic, views: looseViews, accent: '#6cc8ff', get icon() { return themed({ normal: '🧺', christmas: '🧣', newyear: '🎩' }); }, available: true, isNew: true, featured: true, festive: 'pine' },
  { logic: oddoneLogic, views: oddoneViews, accent: '#ff6b6b', icon: '🤨', available: true, isNew: true, festive: 'berry' },
  { logic: mostLogic, views: mostViews, accent: '#ffb703', icon: '👉', available: true, isNew: true, festive: 'berry' },
  { logic: brainLogic, views: brainViews, accent: '#5fd98f', icon: '🧠', available: true, isNew: true, festive: 'pine' },
  { logic: majorityLogic, views: majorityViews, accent: '#ffd166', icon: '📣', available: true, isNew: true, festive: 'pine' },
  { logic: posterLogic, views: posterViews, accent: '#ff6b6b', icon: '🖍️', available: true, isNew: true, festive: 'berry' },
  { logic: phishLogic, views: phishViews, accent: '#ff4d6d', icon: '🎣', available: true },
];

/** Picker order: featured games, then new ones, then the rest. */
const rank = (g: GameModule): number => (g.featured ? 0 : g.isNew ? 1 : 2);
export const GAMES: GameModule[] = [...LISTED].sort((a, b) => rank(a) - rank(b));

/** What the picker lists: just the featured games, unless the others are switched on (or nothing is featured). */
export function pickerGames(older = false): GameModule[] {
  return older || !GAMES.some((g) => g.featured) ? GAMES : GAMES.filter((g) => g.featured);
}

/** The game to highlight: the one picked, or the first in the list if that one is hidden. */
export function shownPick(id: string, older = false): string {
  const list = pickerGames(older);
  return (list.find((g) => g.logic.id === id) ?? list[0]).logic.id;
}

/** What to play after this one: the next game in the list nobody has played, or null once they all have been. */
export function nextUp(after: string, played: string[], older = false): string | null {
  const list = pickerGames(older).filter((g) => g.available);
  const at = list.findIndex((g) => g.logic.id === after);
  return [...list.slice(at + 1), ...list.slice(0, at + 1)].find((g) => !played.includes(g.logic.id))?.logic.id ?? null;
}

/** Every game that counts toward the evening has been played. */
export const countedAll = (played: string[]): boolean => pickerGames(false).filter((g) => g.logic.night).every((g) => played.includes(g.logic.id));

export function gameById(id: string | null | undefined): GameModule | undefined {
  return GAMES.find((g) => g.logic.id === id);
}

/** Several players can share a phone in this game. (Pictionary has just the one phone anyway.) */
export const canShare = (mod: GameModule): boolean => !!mod.views.share;

/** Who plays this game: everyone seated, minus the host (and anyone else off the family list, if there is one), and minus bots and names on a shared phone where the game can't have them. */
export function seatsFor<P extends { bot?: boolean; phone?: string; vip?: boolean; listed?: boolean }>(mod: GameModule, seatedPlayers: P[]): P[] {
  const family = !!mod.logic.hosted && seatedPlayers.some((p) => p.listed);
  return seatedPlayers.filter((p) => (!family || p.listed) && (mod.logic.bot || !p.bot) && (canShare(mod) || !p.phone) && !(mod.logic.hosted && p.vip));
}
