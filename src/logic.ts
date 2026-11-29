// ねこのさんぽみち: スリザーリンク系。格子の点をつないで 1 本の輪にする。マスの数 = そのマスを囲む線の本数。
//
// 盤: R 行 × C 列のマス。点は (R+1) × (C+1)。
// 辺: 横の辺 H(r, c)（点 (r,c)-(r,c+1)、r = 0..R, c = 0..C-1）が先、縦の辺 V(r, c)（点 (r,c)-(r+1,c)）があと。
// 辺の状態: 0 = まだ / 1 = 線 / 2 = ×（線なし）

export const UNK = 0;
export const LINE = 1;
export const CROSS = 2;

export interface Grid {
  R: number;
  C: number;
  nP: number;
  nE: number;
  nH: number;
  /** 辺 e の両端の点 */
  ea: Int16Array;
  eb: Int16Array;
  /** 点ごとの辺 */
  ptEdges: number[][];
  /** マスごとの辺 [上, 下, 左, 右] */
  cellEdges: number[][];
  /** 辺ごとの、となりあうマス */
  edgeCells: number[][];
}

const cache = new Map<string, Grid>();
export function makeGrid(R: number, C: number): Grid {
  const key = `${R}x${C}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const nH = (R + 1) * C;
  const nV = R * (C + 1);
  const nE = nH + nV;
  const nP = (R + 1) * (C + 1);
  const P = (r: number, c: number): number => r * (C + 1) + c;
  const ea = new Int16Array(nE);
  const eb = new Int16Array(nE);
  const ptEdges: number[][] = Array.from({ length: nP }, () => []);
  for (let r = 0; r <= R; r++)
    for (let c = 0; c < C; c++) {
      const e = r * C + c;
      ea[e] = P(r, c);
      eb[e] = P(r, c + 1);
    }
  for (let r = 0; r < R; r++)
    for (let c = 0; c <= C; c++) {
      const e = nH + r * (C + 1) + c;
      ea[e] = P(r, c);
      eb[e] = P(r + 1, c);
    }
  for (let e = 0; e < nE; e++) {
    ptEdges[ea[e]!]!.push(e);
    ptEdges[eb[e]!]!.push(e);
  }
  const cellEdges: number[][] = [];
  const edgeCells: number[][] = Array.from({ length: nE }, () => []);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const ce = [r * C + c, (r + 1) * C + c, nH + r * (C + 1) + c, nH + r * (C + 1) + c + 1];
      cellEdges.push(ce);
      for (const e of ce) edgeCells[e]!.push(r * C + c);
    }
  const g: Grid = { R, C, nP, nE, nH, ea, eb, ptEdges, cellEdges, edgeCells };
  cache.set(key, g);
  return g;
}

export const eH = (g: Grid, r: number, c: number): number => r * g.C + c;
export const eV = (g: Grid, r: number, c: number): number => g.nH + r * (g.C + 1) + c;
export const ptOf = (g: Grid, r: number, c: number): number => r * (g.C + 1) + c;
export const ptRC = (g: Grid, p: number): [number, number] => [Math.floor(p / (g.C + 1)), p % (g.C + 1)];

export type Clues = Int8Array; // -1 = 数なし, 0..3

export interface LevelDef {
  id: string;
  r: number;
  c: number;
  /** 数の並び（行ごと）。'.' = なし */
  clues: string;
  /** 答えの辺（nE 文字の 0/1） */
  loop: string;
  seed: number;
  /** 手筋の段（このレベルを解くのに要る最高の段） */
  tier: number;
  /** 論理だけで解くときの手数（ヒントの数） */
  steps: number;
}

export const parseClues = (l: { clues: string }): Clues => Int8Array.from(l.clues, (ch) => (ch === '.' ? -1 : Number(ch)));
export const cluesToString = (cl: Clues): string => Array.from(cl, (v) => (v < 0 ? '.' : String(v))).join('');
export const parseLoop = (s: string): Uint8Array => Uint8Array.from(s, (ch) => (ch === '1' ? LINE : UNK));

/** 状態で 点・マスごとに 数えたもの */
export interface Counts {
  pl: Int8Array; // 点の線の本数
  pu: Int8Array; // 点の まだの本数
  cl: Int8Array; // マスの線の本数
  cu: Int8Array; // マスの まだの本数
}
export function countState(g: Grid, st: Uint8Array): Counts {
  const pl = new Int8Array(g.nP);
  const pu = new Int8Array(g.nP);
  const cl = new Int8Array(g.R * g.C);
  const cu = new Int8Array(g.R * g.C);
  for (let e = 0; e < g.nE; e++) {
    const s = st[e]!;
    if (s === LINE) {
      pl[g.ea[e]!]!++;
      pl[g.eb[e]!]!++;
      for (const c of g.edgeCells[e]!) cl[c]!++;
    } else if (s === UNK) {
      pu[g.ea[e]!]!++;
      pu[g.eb[e]!]!++;
      for (const c of g.edgeCells[e]!) cu[c]!++;
    }
  }
  return { pl, pu, cl, cu };
}

/** 線が 1 本の輪だけで、数がすべて合っているか（×は見ない） */
export function isSolved(g: Grid, clues: Clues, st: Uint8Array): boolean {
  const { pl, cl } = countState(g, st);
  for (let c = 0; c < clues.length; c++) if (clues[c]! >= 0 && cl[c] !== clues[c]) return false;
  let total = 0;
  let start = -1;
  for (let e = 0; e < g.nE; e++)
    if (st[e] === LINE) {
      total++;
      if (start < 0) start = e;
    }
  if (total < 4) return false;
  for (let p = 0; p < g.nP; p++) if (pl[p] !== 0 && pl[p] !== 2) return false;
  return loopWalk(g, st, start).length === total;
}

/** start の辺から線をたどる（点の列でなく辺の列） */
export function loopWalk(g: Grid, st: Uint8Array, start: number): number[] {
  const out = [start];
  let p = g.eb[start]!;
  let e = start;
  for (let guard = 0; guard < g.nE; guard++) {
    let nx = -1;
    for (const f of g.ptEdges[p]!) if (f !== e && st[f] === LINE) nx = f;
    if (nx < 0 || nx === start) break;
    out.push(nx);
    p = g.ea[nx] === p ? g.eb[nx]! : g.ea[nx]!;
    e = nx;
  }
  return out;
}

/** 輪を点の順に並べる（猫が歩く道）。輪でなければ null */
export function loopPoints(g: Grid, st: Uint8Array): number[] | null {
  let start = -1;
  let total = 0;
  for (let e = 0; e < g.nE; e++)
    if (st[e] === LINE) {
      total++;
      if (start < 0) start = e;
    }
  if (start < 0) return null;
  const es = loopWalk(g, st, start);
  if (es.length !== total) return null;
  const pts = [g.ea[start]!];
  let p = g.eb[start]!;
  for (let i = 1; i < es.length; i++) {
    pts.push(p);
    const f = es[i]!;
    p = g.ea[f] === p ? g.eb[f]! : g.ea[f]!;
  }
  return pts;
}

export const starsOf = (hints: number): number => (hints === 0 ? 3 : hints <= 2 ? 2 : 1);

// ---- 面の元になる「内側のマス」から輪を作る ----
/** inside[cell] = 1 のマスの外周を、辺の状態にする */
export function loopFromRegion(g: Grid, inside: Uint8Array): Uint8Array {
  const st = new Uint8Array(g.nE);
  for (let e = 0; e < g.nE; e++) {
    const cs = g.edgeCells[e]!;
    const a = inside[cs[0]!]!;
    const b = cs.length === 2 ? inside[cs[1]!]! : 0;
    if (a !== b) st[e] = LINE;
  }
  return st;
}

export function cluesFromLoop(g: Grid, st: Uint8Array): Clues {
  const cl = new Int8Array(g.R * g.C);
  for (let c = 0; c < cl.length; c++) for (const e of g.cellEdges[c]!) if (st[e] === LINE) cl[c]!++;
  return cl;
}

/** 内側のマスが 1 本の輪になるか（つながっている・穴がない・点で斜めに触れない） */
export function regionIsLoop(g: Grid, inside: Uint8Array): boolean {
  const { R, C } = g;
  let n = 0;
  let first = -1;
  for (let i = 0; i < inside.length; i++)
    if (inside[i]) {
      n++;
      if (first < 0) first = i;
    }
  if (n === 0) return false;
  const walk = (val: number, seeds: number[], ring: boolean): number => {
    const seen = new Uint8Array(R * C);
    const stack = seeds.filter((s) => inside[s] === val);
    for (const s of stack) seen[s] = 1;
    let cnt = stack.length;
    while (stack.length) {
      const i = stack.pop()!;
      const r = Math.floor(i / C);
      const c = i % C;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= R || cc >= C) continue;
        const j = rr * C + cc;
        if (seen[j] || inside[j] !== val) continue;
        seen[j] = 1;
        cnt++;
        stack.push(j);
      }
    }
    void ring;
    return cnt;
  };
  if (walk(1, [first], false) !== n) return false;
  // 外側: 盤のふちのマス（外側のもの）から行けないマスがあれば穴
  const border: number[] = [];
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) if (r === 0 || c === 0 || r === R - 1 || c === C - 1) border.push(r * C + c);
  const outside = R * C - n;
  if (outside > 0) {
    if (border.every((b) => inside[b] === 1)) return false;
    if (walk(0, border, true) !== outside) return false;
  }
  // 点で斜めに触れる（市松）の禁止
  for (let r = 0; r + 1 < R; r++)
    for (let c = 0; c + 1 < C; c++) {
      const a = inside[r * C + c]!;
      const b = inside[r * C + c + 1]!;
      const d = inside[(r + 1) * C + c]!;
      const e = inside[(r + 1) * C + c + 1]!;
      if (a === e && b === d && a !== b) return false;
    }
  // 盤のふちの外（= 外側）に点で触れる場合: 角のマスだけ内側で、となりが外 → 点で触れる
  // （ふちの外は外側なので、ふちの 2 マスが 内・外 とならんでいても 外が 1 つの輪郭のまま）
  return true;
}
