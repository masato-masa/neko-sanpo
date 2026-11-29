// ソルバー B: 点を 1 つずつ たどる「境目の DP」（解の数を 正確に数える）。A（辺の分岐＋伝播）とは 考え方から 別。
// 状態 = 境目を 横切る線（下へ出る線 down[0..C]・右へ出る線 left）の 道の ラベル ＋ 作りかけの マスの 線の数 ＋ 輪が閉じたか。
// 点 (r,c) で 右の辺と 下の辺を 決める。点の 次数は 0 か 2。同じ道の 両はしが 出会うと 輪が 閉じる（そのとき ほかの線は 無いこと）。
// マス (r-1,c) の 4 辺は 点 (r,c) の 右の辺（= マスの 下の辺）で そろうので、そこで 数を 確かめる。

interface S {
  down: number[];
  left: number;
  cnt: number[];
  closed: boolean;
  ways: number;
}

export function countB(R: number, C: number, clues: ArrayLike<number>): number {
  let cur = new Map<string, S>();
  const norm = (down: number[], left: number): [number[], number] => {
    const map = new Map<number, number>();
    let next = 1;
    const f = (x: number): number => {
      if (x === 0) return 0;
      if (!map.has(x)) map.set(x, next++);
      return map.get(x)!;
    };
    const d = down.map(f);
    const l = f(left);
    return [d, l];
  };
  const key = (s: S): string => `${s.down.join(',')}|${s.left}|${s.cnt.join('')}|${s.closed ? 1 : 0}`;
  const add = (m: Map<string, S>, s: S): void => {
    const [d, l] = norm(s.down, s.left);
    const t: S = { down: d, left: l, cnt: s.cnt, closed: s.closed, ways: s.ways };
    const k = key(t);
    const o = m.get(k);
    if (o) o.ways += t.ways;
    else m.set(k, t);
  };
  add(cur, { down: new Array(C + 1).fill(0), left: 0, cnt: new Array(C).fill(0), closed: false, ways: 1 });

  const clueAt = (r: number, c: number): number => clues[r * C + c]!;

  for (let r = 0; r <= R; r++) {
    for (let c = 0; c <= C; c++) {
      const nxt = new Map<string, S>();
      for (const s of cur.values()) {
        const up = s.down[c]!;
        const lf = c === 0 ? 0 : s.left;
        const nIn = (up > 0 ? 1 : 0) + (lf > 0 ? 1 : 0);
        for (let x = 0; x <= (c < C ? 1 : 0); x++) {
          for (let d = 0; d <= (r < R ? 1 : 0); d++) {
            const deg = nIn + x + d;
            if (deg !== 0 && deg !== 2) continue;
            if (s.closed && deg !== 0) continue;
            const down = s.down.slice();
            let left = 0;
            let closed = s.closed;
            const maxLabel = Math.max(0, ...s.down, s.left) + 1;
            if (nIn === 0 && deg === 2) {
              down[c] = maxLabel;
              left = maxLabel;
            } else if (nIn === 1) {
              const lab = up > 0 ? up : lf;
              down[c] = 0;
              if (x) left = lab;
              if (d) down[c] = lab;
            } else if (nIn === 2) {
              down[c] = 0;
              if (up === lf) {
                // 輪が閉じる: ほかに 線が あってはならない
                if (down.some((v) => v > 0)) continue;
                closed = true;
              } else {
                for (let i = 0; i < down.length; i++) if (down[i] === lf) down[i] = up;
              }
            } else {
              down[c] = 0;
            }
            // 数の確かめ
            const cnt = s.cnt.slice();
            let bad = false;
            if (c < C) {
              if (r >= 1) {
                const n = clueAt(r - 1, c);
                if (n >= 0) {
                  if (cnt[c]! + x !== n) bad = true;
                }
                cnt[c] = 0;
              }
              if (r < R && clueAt(r, c) >= 0) cnt[c] = x;
              else if (r >= R) cnt[c] = 0;
            }
            if (bad) continue;
            if (r < R && d) {
              if (c >= 1 && clueAt(r, c - 1) >= 0) cnt[c - 1]! += 1;
              if (c < C && clueAt(r, c) >= 0) cnt[c]! += 1;
            }
            // 作りかけで 数を こえたら そこで切る
            for (let j = 0; j < C; j++) {
              const rowCell = j < c || (j === c && c < C) ? r : r - 1;
              if (rowCell >= 0 && rowCell < R) {
                const n = clueAt(rowCell, j);
                if (n >= 0 && cnt[j]! > n) bad = true;
              }
            }
            if (bad) continue;
            add(nxt, { down, left: c < C ? left : 0, cnt, closed, ways: s.ways });
          }
        }
      }
      cur = nxt;
    }
  }
  let total = 0;
  for (const s of cur.values()) if (s.closed) total += s.ways;
  return total;
}
