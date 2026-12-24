import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { tokens } from '../src/games/majority/match';
import { CATEGORIES, CLUES, FINALS, clueOf, isRight, readMs, hallsLogic as S } from '../src/games/halls/logic';

const ALL = CLUES.flat(2);

function harness(n = 6, timer: GameCtx['timer'] = 'normal', seed = 5) {
  const seats = 'abcdefgh'.slice(0, n).split('').map((key) => ({ key, name: key }));
  let now = 1_000_000;
  let active = seats.map((p) => p.key);
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer, filter: true, active });
  const s = S.setup(seats, ctx());
  const input = (key: string, data: object) => S.onInput(s, { key, role: 'player' }, { step: s.step, ...data }, ctx());
  const h = {
    s,
    rand,
    input,
    now: () => now,
    pub: () => S.publicState(s, ctx()) as any,
    priv: (key: string) => S.privateState(s, { key, role: 'player' }, ctx()) as any,
    skip: () => S.skip(s, ctx()),
    wait: (ms: number) => ((now += ms), S.tick(s, ctx())),
    drop: (k: string) => (active = active.filter((x) => x !== k)),
    /** Start, and open the clue at [c, r] with the buzzers on. */
    open: (c: number, r: number) => {
      if (s.phase === 'teams') h.skip();
      input(s.up[0], { t: 'pick', c, r });
      h.skip();
    },
    buzz: (t: number, text: string) => {
      input(s.teams[t][0], { t: 'buzz' });
      return input(s.teams[t][0], { t: 'answer', text });
    },
  };
  return h;
}

describe('Christmas Jeopardy', () => {
  it('has 150 unique clues, five for every square, that fit the TV', () => {
    expect(CATEGORIES).toHaveLength(6);
    for (const col of CLUES) for (const pool of col) expect(pool).toHaveLength(5);
    expect(new Set([...ALL, ...FINALS].map((c) => c.q)).size).toBe(162);
    expect(new Set([...ALL, ...FINALS].map((c) => tokens(c.a).join(' '))).size).toBe(162);
    for (const c of [...ALL, ...FINALS]) expect(c.q.length, c.q).toBeLessThanOrEqual(105);
  });

  it('never gives the answer away in the clue', () => {
    for (const c of [...ALL, ...FINALS]) expect(isRight({ ...c, also: [] }, c.q), c.q).toBe(false);
  });

  it('accepts every listed wording, as a question or not, and forgives typos', () => {
    for (const c of [...ALL, ...FINALS]) for (const a of [c.a, ...(c.also ?? [])]) for (const x of [a, `What is ${a}?`, `who's ${a}`]) expect(isRight(c, x), `${c.a} / ${x}`).toBe(true);
    const by = (a: string) => ALL.find((c) => c.a === a)!;
    for (const [a, typed] of [['Lutefisk', 'ludefisk'], ['Mel Tormé', 'mel torme'], ['J.R.R. Tolkien', 'jrr tolkien'], ['Coca-Cola', 'coca cola'], ['Panettone', 'panetonne'], ['Mulled wine', 'its mulled wine'], ['2019', '2019'], ['Tom and Jerry', 'tom & jerry']]) expect(isRight(by(a), typed), typed).toBe(true);
    for (const [a, typed] of [['Yule log', 'log'], ['Blitzen', 'cupid'], ['Last Christmas', 'blue christmas'], ['2019', '2018'], ['Bad Santa', 'santa baby'], ['Seven', 'eleven']]) expect(isRight(by(a), typed), typed).toBe(false);
  });

  it("never names one clue's answer in another that could share its board", () => {
    const flat = (x: string) => ` ${x.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const at = CLUES.flatMap((col, c) => col.flatMap((pool, r) => pool.map((clue) => ({ clue, square: `${c}:${r}` }))));
    const leaks = at.flatMap(({ clue, square }) => {
      const answer = flat(clue.a).replace(/^ a /, ' ');
      return at.filter((x) => x.square !== square && flat(`${x.clue.q} ${x.clue.note ?? ''}`).includes(answer)).map((x) => `${clue.a} / ${x.clue.q}`);
    });
    expect(leaks).toEqual([]);
  });

  it('right scores the clue and takes control; the answer stays hidden until then', () => {
    const h = harness();
    expect(h.s.teams.map((t) => t.length)).toEqual([2, 2, 2]);
    h.skip();
    const picker = h.s.up[0];
    const bystander = h.s.teams.flat().find((k) => k !== picker)!;
    expect(h.input(bystander, { t: 'pick', c: 0, r: 4 })).toBe(false);
    expect(h.input(picker, { t: 'pick', c: 0, r: 4 })).toBe(true);
    const t = (h.s.control + 1) % 3;
    expect(h.input(h.s.teams[t][0], { t: 'buzz' })).toBe(false); // still being read
    h.wait(readMs(clueOf(h.s).q));
    expect(h.s.phase).toBe('buzz');
    expect(h.pub()).toMatchObject({ answer: null, note: null });
    expect(h.buzz(t, clueOf(h.s).a)).toBe(true);
    expect(h.s).toMatchObject({ phase: 'reveal', control: t });
    expect(h.s.scores[t]).toBe(500);
    expect(h.pub().answer).toBe(clueOf(h.s).a);
    h.skip();
    expect(h.s.teams[t]).toContain(h.s.up[0]);
    expect(h.input(h.s.up[0], { t: 'pick', c: 0, r: 4 })).toBe(false); // already played
  });

  it('wrong costs half, never below zero, and the other teams get a go', () => {
    const h = harness();
    h.open(0, 1);
    h.buzz(0, clueOf(h.s).a);
    h.skip();
    h.open(0, 0);
    h.buzz(1, 'no idea');
    expect(h.s.phase).toBe('miss');
    h.wait(3000);
    expect(h.input(h.s.teams[1][1], { t: 'buzz' })).toBe(false);
    h.buzz(0, 'no idea');
    expect(h.s.scores).toEqual([150, 0, 0]);
    h.wait(3000);
    h.wait(12_000);
    expect(h.s.phase).toBe('reveal');
    expect(h.s.control).toBe(0);
  });

  it('most of the other players can allow a miss, which refunds and pays it', () => {
    const h = harness();
    h.open(0, 1);
    h.buzz(0, clueOf(h.s).a);
    h.skip();
    h.open(1, 2);
    h.buzz(0, 'something odd');
    h.skip();
    h.skip();
    expect(h.s.phase).toBe('reveal');
    expect(h.s.scores[0]).toBe(50);
    const [x, y, z] = [...h.s.teams[1], ...h.s.teams[2]];
    expect(h.input(h.s.teams[0][1], { t: 'grant', team: 0 })).toBe(false);
    h.input(x, { t: 'grant', team: 0 });
    expect(h.input(x, { t: 'grant', team: 0 })).toBe(false);
    h.input(y, { t: 'grant', team: 0 });
    expect(h.s.scores[0]).toBe(50);
    h.input(z, { t: 'grant', team: 0 });
    expect(h.s.scores[0]).toBe(500);
    expect(h.input(h.s.teams[2][1], { t: 'grant', team: 0 })).toBe(false);
  });

  it('ends on a bet, with answers secret until all are in', () => {
    const h = harness();
    h.skip();
    h.wait(23 * 60_000);
    h.skip();
    while (h.s.phase !== 'pick') h.skip();
    expect(h.s.lastClue).toBe(true);
    h.s.scores = [2000, 400, 0];
    while (h.pub().phase !== 'bet') h.skip();
    expect(h.priv(h.s.up[1]).options.map((o: any) => o.points)).toEqual([0, 250, 500, 1000]);
    [1, 0.5, 0].forEach((n, t) => h.input(h.s.up[t], { t: 'bet', n }));
    expect(h.s.phase).toBe('final');
    const a = FINALS[h.s.final].a;
    h.input(h.s.up[0], { t: 'answer', text: 'nope' });
    expect(h.pub().tries).toEqual([]);
    h.input(h.s.up[1], { t: 'answer', text: a });
    h.input(h.s.up[2], { t: 'answer', text: a });
    expect(h.s.phase).toBe('finalReveal');
    expect(h.s.scores).toEqual([0, 900, 0]);
    h.skip();
    h.skip();
    expect(S.isOver(h.s)).toBe(true);
    expect(S.results(h.s)[h.s.teams[1][0]]).toBe(900);
  });

  it('the VIP can switch between two and three teams; four or five players make two', () => {
    const h = harness();
    expect(h.input('a', { t: 'teams', n: 2 })).toBe(true);
    expect(h.s.teams.map((t) => t.length)).toEqual([3, 3]);
    expect(h.input('a', { t: 'teams', n: 4 })).toBe(false);
    expect(harness(5).s.teams.map((t) => t.length)).toEqual([3, 2]);
    expect(harness(5).input('a', { t: 'teams', n: 3 })).toBe(false);
  });

  it('hands over when somebody drops out, and does not wait for an empty team', () => {
    const h = harness(6, 'off');
    h.skip();
    const [gone, team] = [h.s.up[0], h.s.control];
    h.drop(gone);
    h.wait(250);
    expect(h.s.up[0]).not.toBe(gone);
    expect(h.s.teams[team]).toContain(h.s.up[0]);
    h.drop(h.s.up[0]);
    h.s.lastClue = true;
    while (h.pub().phase !== 'bet') h.skip();
    h.s.up.forEach((k, t) => t !== team && h.input(k, { t: 'bet', n: 0 }));
    expect(h.s.phase).toBe('final');
  });

  /** A whole game: seconds to pick, buzz and answer, and the chance an answer is right. */
  function play(timer: GameCtx['timer'], [pick, buzz, talk, luck]: number[], n = 6) {
    const h = harness(n, timer, Math.round(talk * 7 + luck * 100));
    const t0 = h.now();
    let step = -1;
    let at = 0;
    let clues = 0;
    const asked: string[] = [];
    while (!S.isOver(h.s)) {
      if (h.s.step !== step) {
        [step, at] = [h.s.step, h.now()];
        if (h.s.phase === 'read') clues = asked.push(clueOf(h.s).q);
      }
      const secs = (h.now() - at) / 1000;
      const text = () => (h.rand() < luck ? (h.s.at ? clueOf(h.s) : FINALS[h.s.final]).a : 'dunno');
      if (h.s.phase === 'pick' && secs >= pick) {
        const open = h.s.used.flatMap((col, c) => col.flatMap((u, r) => (u ? [] : [[c, r]])));
        const [c, r] = open[Math.floor(h.rand() * open.length)];
        h.input(h.s.up[0], { t: 'pick', c, r });
      } else if (h.s.phase === 'buzz' && secs >= buzz) {
        const t = h.s.teams.findIndex((_, i) => !h.s.tries.some((x) => x.team === i));
        h.input(h.s.teams[t][0], { t: 'buzz' });
      } else if (h.s.phase === 'answer' && secs >= talk) h.input(h.s.up[0], { t: 'answer', text: text() });
      else if (h.s.phase === 'bet' && secs >= pick) h.s.up.forEach((k) => h.input(k, { t: 'bet', n: 0.5 }));
      else if (h.s.phase === 'final' && secs >= talk) [...h.s.up].forEach((k) => h.input(k, { t: 'answer', text: text() }));
      h.wait(250);
    }
    expect(new Set(asked).size).toBe(asked.length);
    return { mins: (h.now() - t0) / 60_000, clues };
  }

  it('takes 20 to 30 minutes, quick table or slow', () => {
    for (const timer of ['normal', 'relaxed'] as const) {
      for (const pace of [[3, 1, 4, 0.95], [7, 4, 12, 0.7], [12, 8, 20, 0.5], [19, 11, 29, 0]]) {
        for (const n of [4, 6, 8]) {
          const g = play(timer, pace, n);
          if (process.env.PACE) console.log(timer, n, pace.join('/'), g.mins.toFixed(1), g.clues);
          expect(g.mins).toBeGreaterThanOrEqual(20);
          expect(g.mins).toBeLessThanOrEqual(30);
          expect(g.clues).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
});
