/**
 * Games run by a person. The VIP's phone is the host's: it shows the answers,
 * marks what people say out loud, and moves the game on, so nothing on the TV
 * changes until they tap. The host doesn't play.
 *
 * A game opts in with `hosted: true`. The shell then leaves the host out of the
 * seats, asks privateState for them as role 'host', draws `views.pad` on their
 * phone, and sends the pad's taps here.
 */
import type { GameCtx, GameLogic, Seat } from './game';

/** Names the screen a tap was meant for, so a double tap can't act on the next one. */
export const stepOf = (pub: any): string => String(pub?.step ?? `${pub?.round}:${pub?.phase}`);

/** A tap on the host's phone: Next, or one of the pad's own buttons. */
export function hostInput<S>(L: GameLogic<S>, s: S, data: unknown, ctx: GameCtx): boolean {
  const d = (data ?? {}) as { t?: string; id?: unknown; step?: unknown };
  if (d.step !== stepOf(L.publicState(s, ctx))) return false;
  if (d.t === 'next') {
    L.skip(s, ctx);
    return true;
  }
  return d.t === 'act' && !!L.host?.act?.(s, String(d.id), ctx);
}

/** Players whose names are on the host's own phone, so anything private has to be handed to them. */
export const onHostPhone = (seats: Seat[]): string[] => seats.filter((p) => p.phone && !seats.some((q) => q.key === p.phone)).map((p) => p.key);

/** The state before the host's last ruling, for when a thumb slips. */
export interface Undo {
  label: string;
  state: string;
}
interface Undoable {
  step: number;
  timer: unknown;
  undo: Undo | null;
}

/** Call just before a ruling changes anything. */
export function remember(s: Undoable, label: string): void {
  s.undo = { label, state: JSON.stringify({ ...s, undo: null }) };
}

export function takeBack(s: Undoable): boolean {
  if (!s.undo) return false;
  const step = s.step + 1;
  Object.assign(s, JSON.parse(s.undo.state), { step, timer: null, undo: null });
  return true;
}
