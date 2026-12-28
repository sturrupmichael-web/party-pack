/** A table for testing hosted games: the host's taps go through the same door as their phone's. */
import type { GameCtx, GameLogic, Seat } from '../src/core/game';
import { hostInput, stepOf } from '../src/core/hosted';
import { mulberry32 } from '../src/core/rng';

export function hostTable<S>(L: GameLogic<S>, seats: Seat[] | number, seed = 5, rehearse = false, phones?: Record<string, string>) {
  const people = typeof seats === 'number' ? 'abcdefghijklmno'.slice(0, seats).split('').map((key) => ({ key, name: key })) : seats;
  let now = 1_000_000;
  let active = people.map((p) => p.key);
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer: 'normal', filter: true, active, rehearse, phones });
  const s = L.setup(people, ctx()) as any;
  const pub = () => L.publicState(s, ctx()) as any;
  const tap = (data: object) => hostInput(L, s, { step: stepOf(pub()), ...data }, ctx());
  return {
    s,
    ctx,
    rand,
    pub,
    tap,
    now: () => now,
    priv: (key: string) => L.privateState(s, { key, role: 'player' }, ctx()) as any,
    hostPriv: () => L.privateState(s, { key: 'host', role: 'host' }, ctx()) as any,
    act: (id: string) => tap({ t: 'act', id }),
    /** Next, once for each of these screens, which must be the ones showing. */
    next(...phases: string[]) {
      for (const p of phases) {
        if (s.phase !== p) throw new Error(`expected ${p}, on ${s.phase}`);
        tap({ t: 'next' });
      }
    },
    send: (key: string, data: object) => L.onInput(s, { key, role: 'player' }, { step: s.step, round: s.round, turn: s.turn, ...data }, ctx()),
    wait: (ms: number) => ((now += ms), L.tick(s, ctx())),
    drop: (k: string) => (active = active.filter((x) => x !== k)),
  };
}
