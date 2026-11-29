// ソルバー A: 辺の状態を 分岐しながら 数える（制約伝播つきの深さ優先）。手筋のエンジン（deduce.ts）とは 別の実装。
// 解の数を limit まで数えて、最初の解も返す。
import { CROSS, LINE, UNK, type Clues, type Grid } from './logic.ts';

export interface SolveResult {
  count: number;
  first: Uint8Array | null;
}

export function solveCount(g: Grid, clues: Clues, limit = 2): SolveResult {
  const { nE, nP } = g;
  let count = 0;
  let first: Uint8Array | null = null;

  const propagate = (st: Uint8Array): boolean => {
    let changed = true;
    while (changed) {
      changed = false;
      for (let c = 0; c < clues.length; c++) {
        const n = clues[c]!;
        if (n < 0) continue;
        let l = 0;
        let u = 0;
        for (const e of g.cellEdges[c]!) {
          if (st[e] === LINE) l++;
          else if (st[e] === UNK) u++;
        }
        if (l > n || l + u < n) return false;
        if (u > 0 && (l === n || l + u === n)) {
          const v = l === n ? CROSS : LINE;
          for (const e of g.cellEdges[c]!) if (st[e] === UNK) st[e] = v;
          changed = true;
        }
      }
      for (let p = 0; p < nP; p++) {
        let l = 0;
        let u = 0;
        for (const e of g.ptEdges[p]!) {
          if (st[e] === LINE) l++;
          else if (st[e] === UNK) u++;
        }
        if (l > 2) return false;
        if (l === 1 && u === 0) return false;
        if (u === 0) continue;
        if (l === 2 || (l === 0 && u === 1)) {
          for (const e of g.ptEdges[p]!) if (st[e] === UNK) st[e] = CROSS;
          changed = true;
        } else if (l === 1 && u === 1) {
          for (const e of g.ptEdges[p]!) if (st[e] === UNK) st[e] = LINE;
          changed = true;
        }
      }
    }
    return true;
  };

  const cycleInfo = (st: Uint8Array): 'none' | 'ok' | 'bad' => {
    const uf = new Int16Array(nP).map((_, i) => i);
    const find = (x: number): number => {
      while (uf[x] !== x) {
        uf[x] = uf[uf[x]!]!;
        x = uf[x]!;
      }
      return x;
    };
    let cyc = 0;
    for (let e = 0; e < nE; e++)
      if (st[e] === LINE) {
        const a = find(g.ea[e]!);
        const b = find(g.eb[e]!);
        if (a === b) cyc++;
        else uf[a] = b;
      }
    if (cyc === 0) return 'none';
    if (cyc > 1) return 'bad';
    let root = -1;
    for (let e = 0; e < nE; e++)
      if (st[e] === LINE) {
        const r = find(g.ea[e]!);
        if (root < 0) root = r;
        else if (r !== root) return 'bad';
      }
    return 'ok';
  };

  const rec = (st0: Uint8Array): void => {
    if (count >= limit) return;
    const st = st0.slice();
    if (!propagate(st)) return;
    const cy = cycleInfo(st);
    if (cy === 'bad') return;
    if (cy === 'ok') {
      // 輪が閉じた: 残りは ×。数は 伝播で 合っている（l>n・l+u<n を弾き済み）が、念のため 数え直す
      for (let c = 0; c < clues.length; c++) {
        const n = clues[c]!;
        if (n < 0) continue;
        let l = 0;
        for (const e of g.cellEdges[c]!) if (st[e] === LINE) l++;
        if (l !== n) return;
      }
      count++;
      if (!first) {
        first = st.slice();
        for (let e = 0; e < nE; e++) if (first[e] === UNK) first[e] = CROSS;
      }
      return;
    }
    // 分岐する辺: 線が 1 本の点に つながる まだの辺を 優先
    let pick = -1;
    for (let p = 0; p < nP && pick < 0; p++) {
      let l = 0;
      let cand = -1;
      for (const e of g.ptEdges[p]!) {
        if (st[e] === LINE) l++;
        else if (st[e] === UNK && cand < 0) cand = e;
      }
      if (l === 1 && cand >= 0) pick = cand;
    }
    if (pick < 0) for (let e = 0; e < nE; e++) if (st[e] === UNK) (pick = e, e = nE);
    if (pick < 0) return;
    for (const v of [LINE, CROSS] as const) {
      const t = st.slice();
      t[pick] = v;
      rec(t);
      if (count >= limit) return;
    }
  };
  rec(new Uint8Array(nE));
  return { count, first };
}
