// 人が使う手筋だけで 1 手ずつ進める推論エンジン。ヒントも 面づくりも これを使う。
//
// 段（tier）: 1 数と点 / 2 角 / 3 となりあう 3 / 4 ななめの 3 / 5 小さな輪 / 6 先読み
// どの段のルールも「正しい状態からは 正しいことしか 言わない」ので、全部の手筋で解けた面の答えは 1 つ。
// ルールは 低い段から順に 試し、最初に進んだ 1 手（Step）を返す。
import { CROSS, LINE, UNK, countState, eH, eV, type Clues, type Counts, type Grid } from './logic.ts';

export type RuleId = 'zero' | 'full' | 'exact' | 'pEnd' | 'pFull' | 'pOne' | 'corner1' | 'corner3' | 'adj3' | 'diag3' | 'loop' | 'look';

export interface Step {
  id: RuleId;
  tier: number;
  name: string;
  why: string;
  set: [number, 1 | 2][];
  /** 見せる印: 関係するマス・点 */
  cells: number[];
  pts: number[];
}

export const RULE_TIER: Record<RuleId, number> = {
  zero: 1, full: 1, exact: 1, pEnd: 1, pFull: 1, pOne: 1, corner1: 2, corner3: 2, adj3: 3, diag3: 4, loop: 5, look: 6,
};
export const RULE_NAME: Record<RuleId, string> = {
  zero: '0 は 線なし',
  full: '数が そろった',
  exact: 'のこりが ぴったり',
  pEnd: '行き止まりは だめ',
  pFull: '点は 2 本まで',
  pOne: '出口が ない点',
  corner1: '角の 1',
  corner3: '角の 3',
  adj3: 'となりあう 3',
  diag3: 'ななめの 3',
  loop: '小さな輪は つくらない',
  look: 'もしも の さきよみ',
};
export const TIER_NAME = ['', '数と点', '角', 'となりあう 3', 'ななめの 3', '小さな輪', 'さきよみ'];

const mk = (id: RuleId, why: string, set: [number, 1 | 2][], cells: number[] = [], pts: number[] = []): Step => ({
  id,
  tier: RULE_TIER[id],
  name: RULE_NAME[id],
  why,
  set,
  cells,
  pts,
});

/** 矛盾（正しい状態では起きない）の理由。無ければ null */
export function contradiction(g: Grid, clues: Clues, st: Uint8Array, cn: Counts = countState(g, st)): string | null {
  for (let p = 0; p < g.nP; p++) {
    if (cn.pl[p]! > 2) return '点に 線が 3 本 あつまる';
    if (cn.pl[p] === 1 && cn.pu[p] === 0) return '線が 行き止まりに なる';
  }
  for (let c = 0; c < clues.length; c++) {
    const n = clues[c]!;
    if (n < 0) continue;
    if (cn.cl[c]! > n) return `${n} の まわりに 線が 多すぎる`;
    if (cn.cl[c]! + cn.cu[c]! < n) return `${n} の まわりに 線が とどかない`;
  }
  const lp = loopState(g, clues, st, cn);
  if (lp === 'bad') return '小さな輪が できて しまう';
  return null;
}

/** 線の輪の状態: none = 輪なし / done = 全部そろった 1 つの輪 / bad = 輪ができたが ほかが つじつまが 合わない */
function loopState(g: Grid, clues: Clues, st: Uint8Array, cn: Counts): 'none' | 'done' | 'bad' {
  const uf = new Int16Array(g.nP).map((_, i) => i);
  const find = (x: number): number => {
    while (uf[x] !== x) {
      uf[x] = uf[uf[x]!]!;
      x = uf[x]!;
    }
    return x;
  };
  let cyc = 0;
  let total = 0;
  for (let e = 0; e < g.nE; e++) {
    if (st[e] !== LINE) continue;
    total++;
    const a = find(g.ea[e]!);
    const b = find(g.eb[e]!);
    if (a === b) cyc++;
    else uf[a] = b;
  }
  if (cyc === 0) return 'none';
  if (cyc > 1) return 'bad';
  for (let p = 0; p < g.nP; p++) if (cn.pl[p] !== 0 && cn.pl[p] !== 2) return 'bad';
  // 輪が 1 つ: 線は全部その輪で、数が全部 合っていること
  let roots = 0;
  const seen = new Set<number>();
  for (let e = 0; e < g.nE; e++)
    if (st[e] === LINE) {
      const r = find(g.ea[e]!);
      if (!seen.has(r)) {
        seen.add(r);
        roots++;
      }
    }
  if (roots > 1) return 'bad';
  void total;
  for (let c = 0; c < clues.length; c++) if (clues[c]! >= 0 && cn.cl[c] !== clues[c]) return 'bad';
  return 'done';
}

type Out = Step | null;

function ruleCount(g: Grid, clues: Clues, st: Uint8Array, cn: Counts, which: 'zero' | 'count'): Out {
  for (let c = 0; c < clues.length; c++) {
    const n = clues[c]!;
    if (n < 0 || cn.cu[c] === 0) continue;
    const unk = g.cellEdges[c]!.filter((e) => st[e] === UNK);
    if (which === 'zero') {
      if (n === 0) return mk('zero', '0 の まわりには 線が ひけない。ぜんぶ ×', unk.map((e) => [e, CROSS] as [number, 2]), [c]);
      continue;
    }
    if (n === 0) continue;
    if (cn.cl[c] === n) return mk('full', `${n} の まわりに 線が もう ${n} 本。のこりは ×`, unk.map((e) => [e, CROSS] as [number, 2]), [c]);
    if (cn.cl[c]! + cn.cu[c]! === n)
      return mk('exact', `${n} の まわりは あと ${unk.length} 本 ぴったり。ぜんぶ 線`, unk.map((e) => [e, LINE] as [number, 1]), [c]);
  }
  return null;
}

function rulePoint(g: Grid, st: Uint8Array, cn: Counts): Out {
  for (let p = 0; p < g.nP; p++) {
    const u = cn.pu[p]!;
    if (u === 0) continue;
    const unk = g.ptEdges[p]!.filter((e) => st[e] === UNK);
    if (cn.pl[p] === 2) return mk('pFull', '点には 線が 2 本まで。つながったので のこりは ×', unk.map((e) => [e, CROSS] as [number, 2]), [], [p]);
    if (cn.pl[p] === 1 && u === 1) return mk('pEnd', '線は 行き止まりに できない。出口は この 1 本だけ → 線', [[unk[0]!, LINE]], [], [p]);
    if (cn.pl[p] === 0 && u === 1) return mk('pOne', '出口が 1 本しか ない点は とおれない → ×', [[unk[0]!, CROSS]], [], [p]);
  }
  return null;
}

function ruleCorner(g: Grid, clues: Clues, st: Uint8Array): Out {
  const { R, C } = g;
  // 角のマスと、その角の点を作る 2 本の辺
  const corners: [number, number[]][] = [
    [0, [eH(g, 0, 0), eV(g, 0, 0)]],
    [C - 1, [eH(g, 0, C - 1), eV(g, 0, C)]],
    [(R - 1) * C, [eH(g, R, 0), eV(g, R - 1, 0)]],
    [R * C - 1, [eH(g, R, C - 1), eV(g, R - 1, C)]],
  ];
  for (const [cell, es] of corners) {
    const n = clues[cell]!;
    const unk = es.filter((e) => st[e] === UNK);
    if (unk.length === 0) continue;
    if (n === 1) return mk('corner1', '角の 1: 角の点には 線が 1 本しか 来られない（行き止まり）ので、角の 2 本は ×', unk.map((e) => [e, CROSS] as [number, 2]), [cell]);
    if (n === 3) return mk('corner3', '角の 3: 角の 2 本が 線でないと 3 本に ならない → 角の 2 本は 線', unk.map((e) => [e, LINE] as [number, 1]), [cell]);
  }
  return null;
}

/** 輪を 1 つ つくる仮定が 成り立つか: 線 + extra を 輪にしたとき、ほかの線が 無く、数が すべて 合う */
function closesValidly(g: Grid, clues: Clues, st: Uint8Array, extra: number): boolean {
  const t = st.slice();
  t[extra] = LINE;
  const cn = countState(g, t);
  return loopState(g, clues, t, cn) === 'done';
}

/** この輪（辺の組）が そのまま 正解に なりうるか。×が 付いた辺が あれば ならない */
function ringIsAnswer(g: Grid, clues: Clues, st: Uint8Array, ring: number[]): boolean {
  if (ring.some((e) => st[e] === CROSS)) return false;
  const t = st.slice();
  for (const e of ring) t[e] = LINE;
  return loopState(g, clues, t, countState(g, t)) === 'done';
}

function ruleAdj3(g: Grid, clues: Clues, st: Uint8Array): Out {
  const { R, C } = g;
  const set = (arr: [number, 1 | 2][], e: number, v: 1 | 2): void => {
    if (st[e] === UNK) arr.push([e, v]);
  };
  // 横ならび (r,c) (r,c+1)
  for (let r = 0; r < R; r++)
    for (let c = 0; c + 1 < C; c++) {
      if (clues[r * C + c] !== 3 || clues[r * C + c + 1] !== 3) continue;
      const lines = [eV(g, r, c), eV(g, r, c + 1), eV(g, r, c + 2)];
      // まんなかが × なら 2 つの 3 を ぐるっと 囲む輪（6 本）になる。それが 正解で なければ まんなかは 線
      const ring = [eV(g, r, c), eV(g, r, c + 2), eH(g, r, c), eH(g, r, c + 1), eH(g, r + 1, c), eH(g, r + 1, c + 1)];
      if (ringIsAnswer(g, clues, st, ring)) continue;
      const out: [number, 1 | 2][] = [];
      for (const e of lines) set(out, e, LINE);
      if (r > 0) set(out, eV(g, r - 1, c + 1), CROSS);
      if (r + 1 < R) set(out, eV(g, r + 1, c + 1), CROSS);
      if (out.length) return mk('adj3', 'となりあう 3: まんなかと 両はしの 3 本が 線。まんなかの 先（上と下）は ×', out, [r * C + c, r * C + c + 1]);
    }
  // たてならび (r,c) (r+1,c)
  for (let r = 0; r + 1 < R; r++)
    for (let c = 0; c < C; c++) {
      if (clues[r * C + c] !== 3 || clues[(r + 1) * C + c] !== 3) continue;
      const lines = [eH(g, r, c), eH(g, r + 1, c), eH(g, r + 2, c)];
      const ring = [eH(g, r, c), eH(g, r + 2, c), eV(g, r, c), eV(g, r, c + 1), eV(g, r + 1, c), eV(g, r + 1, c + 1)];
      if (ringIsAnswer(g, clues, st, ring)) continue;
      const out: [number, 1 | 2][] = [];
      for (const e of lines) set(out, e, LINE);
      if (c > 0) set(out, eH(g, r + 1, c - 1), CROSS);
      if (c + 1 < C) set(out, eH(g, r + 1, c + 1), CROSS);
      if (out.length) return mk('adj3', 'となりあう 3: まんなかと 上下の はしの 3 本が 線。まんなかの 先（左と右）は ×', out, [r * C + c, (r + 1) * C + c]);
    }
  return null;
}

function ruleDiag3(g: Grid, clues: Clues, st: Uint8Array): Out {
  const { R, C } = g;
  const add = (out: [number, 1 | 2][], es: number[]): void => {
    for (const e of es) if (st[e] === UNK) out.push([e, LINE]);
  };
  for (let r = 0; r + 1 < R; r++)
    for (let c = 0; c + 1 < C; c++) {
      // 左上と右下
      if (clues[r * C + c] === 3 && clues[(r + 1) * C + c + 1] === 3) {
        const out: [number, 1 | 2][] = [];
        add(out, [eH(g, r, c), eV(g, r, c), eH(g, r + 2, c + 1), eV(g, r + 1, c + 2)]);
        if (out.length) return mk('diag3', 'ななめの 3: まんなかの 点に 近い 2 辺は どちらか 1 本。外がわの 4 本が 線', out, [r * C + c, (r + 1) * C + c + 1]);
      }
      // 右上と左下
      if (clues[r * C + c + 1] === 3 && clues[(r + 1) * C + c] === 3) {
        const out: [number, 1 | 2][] = [];
        add(out, [eH(g, r, c + 1), eV(g, r, c + 2), eH(g, r + 2, c), eV(g, r + 1, c)]);
        if (out.length) return mk('diag3', 'ななめの 3: まんなかの 点に 近い 2 辺は どちらか 1 本。外がわの 4 本が 線', out, [r * C + c + 1, (r + 1) * C + c]);
      }
    }
  return null;
}

function ruleLoop(g: Grid, clues: Clues, st: Uint8Array, cn: Counts): Out {
  // 同じ道の 両はしを つなぐ辺は、そこで 輪が 閉じる。閉じて 正解に ならないなら ×
  const uf = new Int16Array(g.nP).map((_, i) => i);
  const find = (x: number): number => {
    while (uf[x] !== x) {
      uf[x] = uf[uf[x]!]!;
      x = uf[x]!;
    }
    return x;
  };
  for (let e = 0; e < g.nE; e++) if (st[e] === LINE) uf[find(g.ea[e]!)] = find(g.eb[e]!);
  for (let e = 0; e < g.nE; e++) {
    if (st[e] !== UNK) continue;
    const a = g.ea[e]!;
    const b = g.eb[e]!;
    if (cn.pl[a] !== 1 || cn.pl[b] !== 1 || find(a) !== find(b)) continue;
    if (closesValidly(g, clues, st, e)) continue;
    return mk('loop', '輪を とじる 辺だが、これで とじると ほかの 線や 数が あわない（小さな輪）→ ×', [[e, CROSS]], [], [a, b]);
  }
  return null;
}

/** 低い段のルールだけで 行ける所まで 進める（先読み用）。矛盾が出たら その理由、無ければ null */
function propagate(g: Grid, clues: Clues, st: Uint8Array): string | null {
  for (let guard = 0; guard < 400; guard++) {
    const why = contradiction(g, clues, st);
    if (why) return why;
    const s = findStep(g, clues, st, 5);
    if (!s) return null;
    for (const [e, v] of s.set) st[e] = v;
  }
  return null;
}

function ruleLook(g: Grid, clues: Clues, st: Uint8Array): Out {
  // 注目する辺の順: 数のあるマスに 接している辺を先に
  const order: number[] = [];
  const seen = new Uint8Array(g.nE);
  for (let c = 0; c < clues.length; c++)
    if (clues[c]! >= 0) for (const e of g.cellEdges[c]!) if (st[e] === UNK && !seen[e]) ((seen[e] = 1), order.push(e));
  for (let e = 0; e < g.nE; e++) if (st[e] === UNK && !seen[e]) order.push(e);
  for (const e of order) {
    for (const v of [LINE, CROSS] as const) {
      const t = st.slice();
      t[e] = v;
      const why = propagate(g, clues, t);
      if (why) {
        const opp = v === LINE ? CROSS : LINE;
        const cells = g.edgeCells[e]!.slice();
        const p = [g.ea[e]!, g.eb[e]!];
        return mk(
          'look',
          `もしも ここを ${v === LINE ? '線' : '×'} にすると… ${why}。だから ${opp === LINE ? '線' : '×'}`,
          [[e, opp]],
          cells,
          p,
        );
      }
    }
  }
  return null;
}

/** いまの状態から 次の 1 手（なければ null）。maxTier までの手筋を 低い順に 試す */
export function findStep(g: Grid, clues: Clues, st: Uint8Array, maxTier = 6): Step | null {
  const cn = countState(g, st);
  let s: Out = ruleCount(g, clues, st, cn, 'zero');
  if (s) return s;
  s = ruleCount(g, clues, st, cn, 'count');
  if (s) return s;
  s = rulePoint(g, st, cn);
  if (s) return s;
  if (maxTier < 2) return null;
  s = ruleCorner(g, clues, st);
  if (s) return s;
  if (maxTier < 3) return null;
  s = ruleAdj3(g, clues, st);
  if (s) return s;
  if (maxTier < 4) return null;
  s = ruleDiag3(g, clues, st);
  if (s) return s;
  if (maxTier < 5) return null;
  s = ruleLoop(g, clues, st, cn);
  if (s) return s;
  if (maxTier < 6) return null;
  return ruleLook(g, clues, st);
}

export interface Trace {
  solved: boolean;
  steps: Step[];
  st: Uint8Array;
}

/** 空から（または st0 から）手筋だけで 解く */
export function solveLogic(g: Grid, clues: Clues, maxTier: number, st0?: Uint8Array, isDone?: (st: Uint8Array) => boolean): Trace {
  const st = st0 ? st0.slice() : new Uint8Array(g.nE);
  const steps: Step[] = [];
  const done = isDone ?? ((s: Uint8Array) => loopDone(g, clues, s));
  for (let guard = 0; guard < 2000; guard++) {
    if (done(st)) return { solved: true, steps, st };
    const s = findStep(g, clues, st, maxTier);
    if (!s) return { solved: false, steps, st };
    for (const [e, v] of s.set) st[e] = v;
    steps.push(s);
  }
  return { solved: false, steps, st };
}

function loopDone(g: Grid, clues: Clues, st: Uint8Array): boolean {
  const cn = countState(g, st);
  return loopState(g, clues, st, cn) === 'done';
}
