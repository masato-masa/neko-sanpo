// 面の生成（決定的: シード = hash(ワールド, 面, 試行)）。
//   node --experimental-strip-types scripts/gen-levels.ts <1..8>   そのワールドを scripts/part-N.tmp.json へ
//   node --experimental-strip-types scripts/gen-levels.ts merge     全部そろったら src/levels.json へ
//
// つくり方: 1) ランダムな「内側のマス」を育てて 1 本の輪にする（穴・斜め接触なし）
//           2) 輪の 全部の数から、手筋の段 tier 以内で 解ける 範囲で 数を 減らす（守りたい形は 最後まで 残す）
//           3) tier-1 の段では 解けない（= 新しい手筋が ほんとうに 要る）、1 面目は 教える手筋が 道すじに 出る
//           4) ソルバー A（辺の分岐）と B（点の DP）で 解が ちょうど 1 つ
//           5) 手数（steps）が 前の面より 減らない
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { solveLogic, type RuleId } from '../src/deduce.ts';
import {
  cluesFromLoop, cluesToString, loopFromRegion, makeGrid, regionIsLoop, type Clues, type Grid, type LevelDef,
} from '../src/logic.ts';
import { solveCount } from '../src/solver.ts';
import { WORLD_CONF, type WorldConf } from '../src/worlds.ts';
import { countB } from './solver-b.ts';

export const hash3 = (a: number, b: number, c: number): number => {
  let h = 2166136261 >>> 0;
  for (const v of [a, b, c]) {
    h ^= v + 0x9e3779b9;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= h >>> 13;
  }
  return h >>> 0;
};
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 内側のマスを 育てて 1 本の輪にする */
export function randomRegion(g: Grid, rng: () => number, target: number): Uint8Array | null {
  const { R, C } = g;
  const inside = new Uint8Array(R * C);
  inside[Math.floor(rng() * R * C)] = 1;
  let size = 1;
  for (let guard = 0; guard < 600 && size < target; guard++) {
    const cand: number[] = [];
    for (let i = 0; i < R * C; i++) {
      if (inside[i]) continue;
      const r = Math.floor(i / C);
      const c = i % C;
      if ((r > 0 && inside[i - C]) || (r + 1 < R && inside[i + C]) || (c > 0 && inside[i - 1]) || (c + 1 < C && inside[i + 1])) cand.push(i);
    }
    if (!cand.length) break;
    const i = cand[Math.floor(rng() * cand.length)]!;
    inside[i] = 1;
    if (regionIsLoop(g, inside)) size++;
    else inside[i] = 0;
  }
  return size >= Math.max(3, Math.floor(target * 0.8)) && regionIsLoop(g, inside) ? inside : null;
}

const MUST_PROTECT: Partial<Record<RuleId, (g: Grid, full: Clues) => number[]>> = {
  zero: (_g, full) => Array.from(full, (v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0),
  corner1: (g, full) => corners(g).filter((i) => full[i] === 1),
  corner3: (g, full) => corners(g).filter((i) => full[i] === 3),
  adj3: (g, full) => {
    const out = new Set<number>();
    for (let r = 0; r < g.R; r++)
      for (let c = 0; c < g.C; c++) {
        const i = r * g.C + c;
        if (full[i] !== 3) continue;
        if (c + 1 < g.C && full[i + 1] === 3) (out.add(i), out.add(i + 1));
        if (r + 1 < g.R && full[i + g.C] === 3) (out.add(i), out.add(i + g.C));
      }
    return [...out];
  },
  diag3: (g, full) => {
    const out = new Set<number>();
    for (let r = 0; r + 1 < g.R; r++)
      for (let c = 0; c < g.C; c++) {
        const i = r * g.C + c;
        if (full[i] !== 3) continue;
        if (c + 1 < g.C && full[i + g.C + 1] === 3) (out.add(i), out.add(i + g.C + 1));
        if (c > 0 && full[i + g.C - 1] === 3) (out.add(i), out.add(i + g.C - 1));
      }
    return [...out];
  },
};
const corners = (g: Grid): number[] => [0, g.C - 1, (g.R - 1) * g.C, g.R * g.C - 1];

/** 手筋の段の 目安に 合う 「守る数」。tier が 2〜4 のときは その手筋の 形が 盤に あること */
function protectFor(g: Grid, full: Clues, conf: WorldConf, first: boolean): number[] | null {
  const need: RuleId[] = first ? conf.must : conf.tier === 2 ? ['corner1'] : conf.tier === 3 ? ['adj3'] : conf.tier === 4 ? ['diag3'] : [];
  const prot = new Set<number>();
  for (const id of need) {
    const f = MUST_PROTECT[id];
    if (!f) continue;
    const cells = f(g, full);
    if (!cells.length) {
      if (conf.tier === 2 && id === 'corner1') {
        // 角の 3 でも 良い（2 つの 角ルールの どちらか）
        const c3 = MUST_PROTECT.corner3!(g, full);
        if (c3.length && !first) {
          c3.forEach((i) => prot.add(i));
          continue;
        }
      }
      return null;
    }
    cells.forEach((i) => prot.add(i));
  }
  return [...prot];
}

export interface Cand {
  def: LevelDef;
  rules: Set<RuleId>;
}

/** 面の 候補 1 つ（決定的）。条件に 合わなければ null */
export function candidate(wi: number, k: number, attempt: number, minSteps: number): Cand | null {
  const conf = WORLD_CONF[wi]!;
  const [R, C] = conf.sizes[k]!;
  const g = makeGrid(R, C);
  const seed = hash3(wi + 1, k + 1, attempt);
  const rng = mulberry32(seed);
  const frac = 0.42 + rng() * 0.22;
  const inside = randomRegion(g, rng, Math.round(frac * R * C));
  if (!inside) return null;
  const loop = loopFromRegion(g, inside);
  const full = cluesFromLoop(g, loop);
  if (full.some((v) => v > 3)) return null;
  const first = k === 0;
  const prot = protectFor(g, full, conf, first);
  if (!prot) return null;
  // 数を へらす
  const clues = Int8Array.from(full);
  const budget = conf.looks?.[k] ?? 0;
  const okClues = (): boolean => {
    const t = solveLogic(g, clues, conf.tier);
    return t.solved && t.steps.filter((s) => s.id === 'look').length <= budget;
  };
  if (!okClues()) return null;
  const order = Array.from({ length: R * C }, (_, i) => i).filter((i) => !prot.includes(i));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (const i of order) {
    const keep = clues[i]!;
    clues[i] = -1;
    // 低い段で まず試し、だめなら 最高の段で
    if (!okClues()) clues[i] = keep;
  }
  const trace = solveLogic(g, clues, conf.tier);
  if (!trace.solved) return null;
  const tier = Math.max(...trace.steps.map((s) => s.tier));
  if (tier !== conf.tier) return null;
  const rules = new Set(trace.steps.map((s) => s.id));
  if (first) for (const m of conf.must) if (!rules.has(m)) return null;
  if (conf.tier === 2 && !rules.has('corner1') && !rules.has('corner3')) return null;
  if (trace.steps.length < minSteps) return null;
  const nClue = clues.filter((v) => v >= 0).length;
  if (nClue < 3) return null;
  return {
    def: { id: `${wi + 1}-${k + 1}`, r: R, c: C, clues: cluesToString(clues), loop: Array.from(loop, (v) => (v === 1 ? '1' : '0')).join(''), seed, tier, steps: trace.steps.length },
    rules,
  };
}

/** A と B の 両方で 解が ちょうど 1 つ（面の答えとも 一致） */
export function verifyUnique(def: LevelDef): boolean {
  const g = makeGrid(def.r, def.c);
  const clues = Int8Array.from(def.clues, (ch) => (ch === '.' ? -1 : Number(ch)));
  const a = solveCount(g, clues, 2);
  if (a.count !== 1 || !a.first) return false;
  for (let e = 0; e < g.nE; e++) if ((a.first[e] === 1 ? '1' : '0') !== def.loop[e]) return false;
  return countB(def.r, def.c, clues) === 1;
}

/** prev0: 前のワールドの 最後の面の 手数。手数は ワールドを またいでも 下がらない（全 40 面で 単調）。
 *  「前より ちょうど 少し 上」を 狙う（窓 [prev, prev+gap]）。見つからなければ 窓を 広げる梯子（最終段は 上限なし）。 */
export function generateWorld(wi: number, log = false, prev0 = 0): LevelDef[] {
  const conf = WORLD_CONF[wi]!;
  const out: LevelDef[] = [];
  let prev = prev0;
  for (let k = 0; k < conf.sizes.length; k++) {
    let picked: Cand | null = null;
    for (const gap of prev0 === 0 && k === 0 ? [1000] : [3, 6, 12, 1000]) {
      for (let attempt = 0; attempt < 300 && !picked; attempt++) {
        const cand = candidate(wi, k, attempt, prev);
        if (!cand || cand.def.steps > prev + gap) continue;
        if (!verifyUnique(cand.def)) continue;
        picked = cand;
      }
      if (picked) break;
    }
    if (!picked) throw new Error(`面が 作れない: W${wi + 1}-${k + 1}（前の手数 ${prev}）`);
    prev = picked.def.steps;
    out.push(picked.def);
    if (log) console.log(`  ${picked.def.id} ${conf.sizes[k]!.join('x')} tier ${picked.def.tier} steps ${picked.def.steps} clues ${picked.def.clues.replace(/\./g, '').length}`);
  }
  return out;
}

if (process.argv[1]?.endsWith('gen-levels.ts')) {
  const arg = process.argv[2];
  if (arg === 'merge') {
    const worlds = WORLD_CONF.map((w, i) => {
      const f = `scripts/part-${i + 1}.tmp.json`;
      if (!existsSync(f)) throw new Error(`${f} が ない`);
      return { name: w.name, levels: JSON.parse(readFileSync(f, 'utf8')) as LevelDef[] };
    });
    writeFileSync('src/levels.json', JSON.stringify(worlds));
    console.log('src/levels.json を書きました');
  } else {
    const wi = Number(arg) - 1;
    const t0 = Date.now();
    console.log(`W${wi + 1} ${WORLD_CONF[wi]!.name}`);
    const prevFile = `scripts/part-${wi}.tmp.json`;
    const prev0 = wi === 0 ? 0 : (JSON.parse(readFileSync(prevFile, 'utf8')) as LevelDef[]).at(-1)!.steps;
    const lv = generateWorld(wi, true, prev0);
    writeFileSync(`scripts/part-${wi + 1}.tmp.json`, JSON.stringify(lv));
    console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
