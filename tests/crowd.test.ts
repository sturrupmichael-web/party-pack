/** Fifteen players and a host at the laptop who isn't one of them. */
import { describe, expect, it } from 'vitest';
import type { GameCtx, GameLogic, Seat } from '../src/core/game';
import { pidKey } from '../src/core/protocol';
import { mulberry32 } from '../src/core/rng';
import { MAX_PLAYERS, addName, applyResult, benchExtras, join, newRoom, seatAudience, seated } from '../src/core/room';
import { CREW_NAMES } from '../src/core/share';
import { GAMES } from '../src/games';
import { OPEN_POINTS, brainLogic, pairOf } from '../src/games/brain/logic';
import { clueOf, hallsLogic } from '../src/games/halls/logic';
import { majorityLogic, question as feudQuestion } from '../src/games/majority/logic';
import { mostLogic } from '../src/games/most/logic';
import { CROWD_POINTS, oddoneLogic, panel } from '../src/games/oddone/logic';
import { posterLogic } from '../src/games/poster/logic';
import { question as sockQuestion, stockingLogic } from '../src/games/stocking/logic';

/** Games that seat fifteen and have the host's buttons. */
const CROWD_GAMES = GAMES.filter((g) => g.isNew).map((g) => g.logic.id);

/** Three phones with five names on each. */
const FIFTEEN: Seat[] = [0, 1, 2].flatMap((p) => Array.from({ length: 5 }, (_, i) => ({ key: i ? `p${p}-${i}` : `p${p}`, name: `P${p}${i}`, ...(i ? { phone: `p${p}` } : {}) })));

/** Two from each phone, for a play-test. */
const SIX = FIFTEEN.filter((p) => !/-[234]$/.test(p.key));

function table<S>(L: GameLogic<S>, seats = FIFTEEN, seed = 4, rehearse = false) {
  let now = 1_000_000;
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer: 'normal', filter: true, active: seats.map((s) => s.key), rehearse });
  const s = L.setup(seats, ctx()) as any;
  return {
    s,
    ctx,
    send: (key: string, data: object) => L.onInput(s, { key, role: 'player' }, { step: s.step, round: s.round, turn: s.turn, ...data }, ctx()),
    skip: () => L.skip(s, ctx()),
    wait: (ms: number) => ((now += ms), L.tick(s, ctx())),
    pub: () => L.publicState(s, ctx()) as any,
    priv: (key: string) => L.privateState(s, { key, role: 'player' }, ctx()) as any,
    buttons: () => L.host!.actions!(s, ctx()).map((a) => a.id),
    press: (id: string) => L.host!.act!(s, id, ctx()),
    fix: (id: string, by: number) => L.host!.adjust(s, id, by),
  };
}

describe('a room of fifteen', () => {
  it('seats everyone from three phones, each with their own look', () => {
    const r = newRoom('ABCD', 'halls');
    for (let p = 0; p < 3; p++) {
      join(r, `pid${p}`, `Cap${p}`, p, pidKey);
      for (let i = 1; i < 5; i++) expect(addName(r, pidKey(`pid${p}`), `N${p}${i}`, p).ok).toBe(true);
    }
    expect(seated(r)).toHaveLength(15);
    expect(new Set(seated(r).map((p) => p.look)).size).toBe(15);
  });

  it('the crowd games take them all; the others still take eight and give the rest their seats back', () => {
    for (const g of GAMES) expect(g.logic.maxPlayers, g.logic.id).toBe(CROWD_GAMES.includes(g.logic.id) ? MAX_PLAYERS : 8);
    const r = newRoom('ABCD', 'mole');
    for (let i = 0; i < 12; i++) join(r, `pid${i}`, `N${i}`, i, pidKey);
    r.pub.players[10].score = 700;
    const looks = r.pub.players.map((p) => p.look);
    benchExtras(r, seated(r).slice(8));
    expect(seated(r)).toHaveLength(8);
    applyResult(r, { gameId: 'mole', title: 'Mole Hunt', points: {} });
    seatAudience(r);
    expect(seated(r)).toHaveLength(12);
    expect(r.pub.players.map((p) => p.look)).toEqual(looks);
    expect(r.pub.players[10].score).toBe(700);
  });

  it('gives the crowd games host buttons, and leaves the others alone', () => {
    for (const g of GAMES) expect(!!g.logic.host, g.logic.id).toBe(CROWD_GAMES.includes(g.logic.id));
  });
});

describe('Christmas Jeopardy with fifteen', () => {
  it('makes each phone a team of five', () => {
    const h = table(hallsLogic);
    expect(h.s.teams.map((t: string[]) => t.map((k) => k.slice(0, 2)))).toEqual(h.s.teams.map((t: string[]) => Array(5).fill(t[0].slice(0, 2))));
    expect(h.buttons()).toEqual([]);
  });

  it('lets the host allow a miss, and take back a right answer', () => {
    const h = table(hallsLogic);
    h.skip(); // teams
    h.skip(); // pick: takes the cheapest square, worth 100
    h.skip(); // read
    h.s.scores = [500, 500, 500];
    const [a, b] = [h.s.teams[0][0], h.s.teams[1][2]];
    h.send(a, { t: 'buzz' });
    h.send(a, { t: 'answer', text: 'zzzz' });
    expect(h.s.scores[0]).toBe(450);
    expect(h.buttons()).toEqual([]); // the others can still buzz, so no ruling yet
    h.skip();
    h.send(b, { t: 'buzz' });
    h.send(b, { t: 'answer', text: clueOf(h.s).a });
    expect(h.s.phase).toBe('reveal');
    expect(h.buttons()).toEqual(['ok0', 'no1']);
    expect(h.press('ok0')).toBe(true);
    expect(h.press('no1')).toBe(true);
    expect(h.s.scores).toEqual([600, 450, 500]);
    expect(h.press('ok1')).toBe(true);
    expect(h.press('no0')).toBe(true);
    expect(h.s.scores).toEqual([450, 600, 500]);
    h.fix('2', -9999);
    expect(h.s.scores[2]).toBe(0);
  });
});

describe('the Family Feuds with fifteen', () => {
  it('deals teams of eight and seven, and everyone gets a go', () => {
    for (const L of [majorityLogic, stockingLogic] as GameLogic<any>[]) {
      const h = table(L);
      expect(h.s.teams.map((t: string[]) => t.length).sort()).toEqual([7, 8]);
      const went = new Set<string>();
      for (let i = 0; i < 4000 && h.s.phase !== 'done'; i++) {
        for (const k of [h.s.up].flat()) if (k) went.add(k);
        // Slow enough to be a real table; skipping a turn is a miss.
        h.wait(15_000);
        h.skip();
      }
      expect(went.size, L.id).toBe(15);
    }
  });

  it('Family Feud: a miss can be taken back, during the next go or after a steal', () => {
    const h = table(majorityLogic);
    h.skip(); // teams
    h.send(h.s.up[0], { t: 'answer', text: feudQuestion(h.s).answers[0].text });
    h.skip(); // raceEnd
    const first = h.s.up[0];
    const line = [...h.s.next];
    h.send(first, { t: 'answer', text: 'zzzz' });
    expect(h.s.strikes).toBe(1);
    h.skip(); // on to the next player
    expect(h.s.up[0]).not.toBe(first);
    expect(h.buttons()).toEqual(['back']);
    h.press('back');
    expect(h.s).toMatchObject({ phase: 'turn', strikes: 0, up: [first], misses: [], next: line });
    expect(h.buttons()).toEqual([]);
    // Three misses, then a missed steal.
    for (let i = 0; i < 3; i++) (h.skip(), h.skip());
    expect(h.s.phase).toBe('steal');
    const thief = h.s.up[0];
    h.send(thief, { t: 'answer', text: 'qqqq' });
    expect(h.s.phase).toBe('stealEnd');
    h.press('back');
    expect(h.s).toMatchObject({ phase: 'steal', strikes: 3, up: [thief] });
    h.send(thief, { t: 'answer', text: feudQuestion(h.s).answers[1].text });
    h.skip();
    expect(h.s.history[0].stolen).toBe(true);
  });

  it('Christmas Family Feud: taking back a miss clears the coal and nobody loses their place', () => {
    const h = table(stockingLogic);
    h.skip();
    const [first, line] = [h.s.up, [...h.s.next]];
    h.send(first, { t: 'answer', text: 'zzzz' });
    h.skip();
    const rival = h.s.up;
    h.press('back');
    expect(h.s).toMatchObject({ phase: 'turn', up: first, coal: [0, 0], next: line, misses: [] });
    h.send(first, { t: 'answer', text: sockQuestion(h.s).answers[0].text });
    h.skip();
    expect(h.s.up).toBe(rival);
  });

  it('the winner follows a score fixed on the last screen', () => {
    for (const L of [majorityLogic, stockingLogic] as GameLogic<any>[]) {
      const h = table(L);
      for (let i = 0; i < 4000 && h.s.phase !== 'over'; i++) (h.wait(15_000), h.skip());
      h.fix('0', 100_000);
      expect(h.pub().winner).toBe(0);
      h.fix('1', 200_000);
      expect(h.pub().winner).toBe(1);
    }
  });
});

describe('Pictionary with fifteen', () => {
  const start = (seats = FIFTEEN, rehearse = false) => {
    const h = table(posterLogic, seats, 4, rehearse);
    h.send('p0', { t: 'begin' });
    expect(h.s.phase).toBe('teams');
    return h;
  };

  it('deals three teams that follow the phones', () => {
    const h = start();
    for (const t of h.s.teams) expect(new Set(t.map((i: number) => h.s.names[i].slice(0, 2))).size).toBe(1);
  });

  it("gives the artist's team first go, then opens it to steals", () => {
    const h = start();
    h.send('p0', { t: 'start' });
    h.send('p0', { t: 'choose', i: 1 });
    h.send('p0', { t: 'go' });
    expect(h.buttons()).toEqual(['won0']);
    expect(h.send('p0', { t: 'won', i: 2 })).toBe(false);
    expect(h.press('won2')).toBe(false);
    expect(h.wait(46_000)).toBe(true);
    expect(h.pub().open).toBe(true);
    expect(h.buttons()).toEqual(['won0', 'won1', 'won2']);
    expect(h.press('won2')).toBe(true);
    expect(h.pub().scores).toEqual([0, 0, 200]);
    expect(h.press('fix')).toBe(true);
    expect(h.send('p0', { t: 'won', i: 0 })).toBe(true);
    expect(h.pub().scores).toEqual([200, 0, 0]);
    h.fix('1', 100);
    h.fix('1', -500);
    expect(h.pub().scores).toEqual([200, 0, 0]);
    // Everyone on the team gets the team's points on the running scoreboard.
    const got = posterLogic.results(h.s);
    expect(Object.values(got).filter((n) => n === 200)).toHaveLength(5);
  });

  it('everyone draws in 20 to 31 minutes, with six too', () => {
    for (const [secs, seats] of [85, 100, 115].flatMap((t) => [[t, FIFTEEN], [t, SIX]] as Array<[number, Seat[]]>)) {
      const h = start(seats, seats === SIX);
      h.send('p0', { t: 'start' });
      let spent = 0;
      while (h.s.phase !== 'final') {
        h.send('p0', { t: 'choose', i: 0 });
        h.send('p0', { t: 'go' });
        h.press(h.buttons()[0]);
        h.wait(secs * 1000);
        spent += secs;
        h.send('p0', { t: 'next' });
      }
      expect(new Set(h.s.rounds.map((r: any) => r.drawer)).size, `${secs}s`).toBe(seats.length);
      expect(spent / 60).toBeGreaterThanOrEqual(20);
      expect(spent / 60).toBeLessThanOrEqual(31);
    }
  });

  it('is still everyone for themselves with a small group, unless they choose teams', () => {
    const six = FIFTEEN.slice(0, 6);
    const solo = table(posterLogic, six);
    solo.send('p0', { t: 'begin' });
    expect(solo.s).toMatchObject({ phase: 'pick', teams: null });
    const teams = table(posterLogic, six);
    teams.send('p0', { t: 'teams', on: true });
    teams.send('p0', { t: 'begin' });
    expect(teams.s.teams.map((t: number[]) => t.length)).toEqual([3, 3]);
    expect(CREW_NAMES.length).toBe(3);
  });
});

const KEYS = FIFTEEN.map((p) => p.key);

describe('Most Likely To with fifteen', () => {
  it('everyone votes on all fifteen names, and the host can fix a score', () => {
    const h = table(mostLogic);
    h.skip();
    KEYS.forEach((k, i) => expect(h.send(k, { t: 'vote', pick: i < 6 ? 'p2-4' : KEYS[i] })).toBe(true));
    expect(h.s).toMatchObject({ phase: 'reveal', picked: ['p2-4'] });
    h.fix('p2', 50);
    h.fix('p2', -200);
    h.fix('p0', 150);
    expect(mostLogic.results(h.s)).toMatchObject({ p2: 0, p0: 450 });
  });
});

describe('Odd One In with fifteen', () => {
  it('puts one team of five on the spot and has the other ten vote', () => {
    const h = table(oddoneLogic);
    const spot = panel(h.s);
    const rest = KEYS.filter((k) => !spot.includes(k));
    expect([spot.length, rest.length]).toEqual([5, 10]);
    h.wait(60_000);
    expect(h.s.phase).toBe('answer');
    const text = h.s.plan[0].kind === 'who' ? 'p0' : '7';
    expect(h.send(rest[0], { t: 'answer', text })).toBe(false);
    // Nobody off the spot is told a question, and nobody anywhere is told who's odd.
    expect(h.priv(rest[0]).question).toBeNull();
    expect(JSON.stringify([h.pub(), h.priv(rest[0])])).not.toContain(JSON.stringify(h.s.plan[0].odd));
    for (const k of spot) expect(h.send(k, { t: 'answer', text })).toBe(true);
    h.wait(20_000);
    for (const k of KEYS) h.send(k, { t: 'ready' });
    expect(h.s.phase).toBe('vote');
    const odd = h.s.odds[0];
    const mate = spot.find((k) => k !== odd)!;
    expect(h.send(mate, { t: 'vote', target: odd })).toBe(false);
    expect(h.send(rest[0], { t: 'vote', target: rest[1] })).toBe(false);
    rest.forEach((k, i) => h.send(k, { t: 'vote', target: i < 7 ? odd : mate }));
    expect(h.s).toMatchObject({ phase: 'verdict', caught: true });
    expect(h.s.points).toMatchObject({ [rest[0]]: 300, [rest[9]]: 0, [odd]: 3 * CROWD_POINTS.fool, [mate]: CROWD_POINTS.mates });
  });

  it('gives each team the same number of turns, and always picks the odd one from the team that is up', () => {
    for (let seed = 1; seed < 20; seed++) {
      const { s } = table(oddoneLogic, FIFTEEN, seed);
      expect(s.plan.length % 3).toBe(0);
      s.odds.forEach((k: string, i: number) => expect(s.teams[i % 3]).toContain(k));
    }
  });
});

describe('Same Brain with fifteen', () => {
  it('one brain answers first, then a team mate sends the guess', () => {
    const h = table(brainLogic);
    expect(h.s.teams.map((t: string[]) => t.length)).toEqual([5, 5, 5]);
    h.skip();
    const [brain, sender] = pairOf(h.s, 0);
    expect(h.send(sender, { t: 'answer', text: 'soda' })).toBe(false);
    expect(h.send(brain, { t: 'answer', text: 'pop' })).toBe(true);
    // The sender's phone must not be told what the brain said.
    expect(JSON.stringify([h.pub(), h.priv(sender)])).not.toContain('"pop"');
    expect(h.send(sender, { t: 'answer', text: 'soda' })).toBe(true);
    for (const t of [1, 2]) for (const k of pairOf(h.s, t)) h.send(k, { t: 'answer', text: 'tea' });
    h.skip(); // straight to the argument
    expect(h.buttons()).toEqual(['ok0', 'no1', 'no2']);
    expect(h.press('ok0')).toBe(true);
    expect(h.press('no1')).toBe(true);
    expect(h.s.score).toEqual([OPEN_POINTS, 0, OPEN_POINTS]);
    expect(h.send(pairOf(h.s, 1)[0], { t: 'plead' })).toBe(false); // the host has ruled
    h.skip();
    expect(pairOf(h.s, 0)[0]).not.toBe(brain);
  });

  it('"which of you" can be anyone on the team, and everyone gets to be the brain', () => {
    const h = table(brainLogic);
    h.skip();
    const brains = new Set<string>();
    for (let r = 0; r < 5; r++) {
      const { duo } = h.s.prompts[h.s.round];
      const [brain] = pairOf(h.s, 0);
      brains.add(brain);
      if (duo) {
        const mate = h.s.teams[0].find((k: string) => !pairOf(h.s, 0).includes(k));
        expect(h.send(brain, { t: 'answer', pick: h.s.teams[1][0] })).toBe(false);
        expect(h.send(brain, { t: 'answer', pick: mate })).toBe(true);
      }
      (h.skip(), h.skip(), h.skip());
    }
    expect(brains.size).toBe(5);
  });
});

describe('play-testing the big group with six', () => {
  const teamSizes = (t: unknown[][]) => t.map((x) => x.length);

  it('three phones are three teams, as they will be with fifteen', () => {
    const odd = table(oddoneLogic, SIX, 4, true).s;
    const brain = table(brainLogic, SIX, 4, true).s;
    const poster = table(posterLogic, SIX, 4, true);
    poster.send('p0', { t: 'begin' });
    for (const s of [odd, brain, poster.s]) expect(teamSizes(s.teams)).toEqual([2, 2, 2]);
    expect(brain.crews).toBe(true);
    expect(teamSizes(table(hallsLogic, SIX, 4, true).s.teams)).toEqual([2, 2, 2]);
  });

  it('without it, six people get the small-group rules', () => {
    expect(table(oddoneLogic, SIX).s.teams).toBeNull();
    expect(table(brainLogic, SIX).s.crews).toBe(false);
  });

  it('a team of two on the spot still makes a round', () => {
    const h = table(oddoneLogic, SIX, 4, true);
    h.wait(60_000);
    for (const k of panel(h.s)) h.send(k, { t: 'answer', text: h.s.plan[0].kind === 'who' ? 'p0' : '7' });
    expect(h.s).toMatchObject({ phase: 'show', void: false });
  });

  it('makes no difference to fifteen', () => {
    for (const L of [oddoneLogic, brainLogic, hallsLogic, majorityLogic, stockingLogic]) {
      expect(JSON.stringify(table(L as GameLogic<any>, FIFTEEN, 4, true).s)).toBe(JSON.stringify(table(L as GameLogic<any>).s));
    }
  });
});
