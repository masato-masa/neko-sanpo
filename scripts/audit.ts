// 全面の再検証（npm test）:
//   ・形: 8 ワールド × 5 面 = 40 面。盤は 3×3〜7×7。数は 答えの輪から 決まっている。localStorage の接頭辞。音・画像ファイルが無い。
//   ・解の数: ソルバー A（辺の分岐＋伝播）と B（点の境目 DP）の どちらも 全面で ちょうど 1 つ、答えの輪と 一致。
//   ・A と B の 突き合わせ: ランダムな小さい盤（数が 矛盾して 解 0 のものも）で 解の数が 毎回 一致。
//   ・論理: 手筋だけで 解ける。1 つ低い段では 解けない（= 新しい手筋が ほんとうに 要る）。道すじの 1 手ごとが 答えと 合っている。
//   ・1 面目: ワールドで 教える手筋が 道すじに 出る。先読みの 手数は 上限以内。
//   ・ヒント: 空から ヒントだけで 最後まで 解ける。ランダムに 正しい印を つけた 途中からも 解ける。
//   ・難度: ワールド内で 盤の広さ・手筋の段・ヒント数（手数）が 下がらない。段は ワールドが 進んでも 下がらない。
//   ・再現: 生成器を もう一度 走らせると 同じ levels.json になる。
import { readFileSync, readdirSync } from 'node:fs';
import data from '../src/levels.json' with { type: 'json' };
import { RULE_NAME, findStep, solveLogic, type RuleId } from '../src/deduce.ts';
import {
  CROSS, LINE, UNK, cluesFromLoop, isSolved, loopFromRegion, makeGrid, parseClues, parseLoop, regionIsLoop, type LevelDef,
} from '../src/logic.ts';
import { solveCount } from '../src/solver.ts';
import { WORLD_CONF } from '../src/worlds.ts';
import { generateWorld, mulberry32, randomRegion } from './gen-levels.ts';
import { countB } from './solver-b.ts';

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  if (!cond) {
    fails++;
    if (fails <= 40) console.error(`× ${msg}`);
  }
};
const t0 = Date.now();
const worlds = data as { name: string; levels: LevelDef[] }[];
const all = worlds.flatMap((w, wi) => w.levels.map((l, k) => ({ ...l, wi, k })));

// ---- 形 ----
ok(worlds.length === 8, `ワールドが 8 つでない: ${worlds.length}`);
ok(all.length === 40, `面が 40 でない: ${all.length}`);
worlds.forEach((w, wi) => ok(w.levels.length === 5 && w.name === WORLD_CONF[wi]!.name, `W${wi + 1} の面数・名前`));
ok(new Set(all.map((l) => l.id)).size === all.length, 'ID が重複している');
ok(new Set(all.map((l) => `${l.r}x${l.c}:${l.clues}`)).size === all.length, '盤が重複している');
const sizes = all.map((l) => [l.r, l.c] as const);
ok(Math.min(...sizes.map(([r, c]) => Math.min(r, c))) === 3 && Math.max(...sizes.map(([r, c]) => Math.max(r, c))) === 7, '盤が 3×3〜7×7 でない');
ok(all.some((l) => l.r === 3 && l.c === 3) && all.some((l) => l.r === 7 && l.c === 7), '3×3 と 7×7 が 両方ある');
for (const l of all) {
  const g = makeGrid(l.r, l.c);
  ok(l.id === `${l.wi + 1}-${l.k + 1}`, `${l.id}: ID`);
  ok(l.clues.length === l.r * l.c && /^[.0-3]+$/.test(l.clues), `${l.id}: 数の文字`);
  ok(l.loop.length === g.nE && /^[01]+$/.test(l.loop), `${l.id}: 答えの長さ`);
  const loop = parseLoop(l.loop);
  const full = cluesFromLoop(g, loop);
  const cl = parseClues(l);
  ok(cl.every((v, i) => v < 0 || v === full[i]), `${l.id}: 数が 答えの輪と 合わない`);
  ok(isSolved(g, cl, loop), `${l.id}: 答えが 輪として 成立しない`);
  const flip = loop.slice();
  flip[0] = flip[0] === LINE ? UNK : LINE;
  ok(!isSolved(g, cl, flip), `${l.id}: 1 辺 ちがう輪が 正解になる`);
  ok(cl.filter((v) => v >= 0).length >= 3, `${l.id}: 数が 少なすぎる`);
}

// ---- 解の数: A と B ----
for (const l of all) {
  const g = makeGrid(l.r, l.c);
  const cl = parseClues(l);
  const a = solveCount(g, cl, 3);
  ok(a.count === 1, `${l.id}: A の解の数 ${a.count}`);
  ok(!!a.first && Array.from(a.first, (v) => (v === LINE ? '1' : '0')).join('') === l.loop, `${l.id}: A の解が 答えと ちがう`);
  const b = countB(l.r, l.c, cl);
  ok(b === 1, `${l.id}: B の解の数 ${b}`);
}

// ---- A と B の 突き合わせ（ランダム）----
let diffCases = 0;
let zeroCases = 0;
let multiCases = 0;
{
  const rng = mulberry32(20261129);
  for (let t = 0; t < 400; t++) {
    const R = 2 + Math.floor(rng() * 3);
    const C = 2 + Math.floor(rng() * 3);
    const g = makeGrid(R, C);
    const cl = new Int8Array(R * C).fill(-1);
    const mode = t % 3;
    if (mode === 0) {
      // 本物の輪から 一部だけ 数を 残す（解が 複数に なりやすい）
      const inside = randomRegion(g, rng, Math.round((0.35 + rng() * 0.3) * R * C));
      if (!inside) continue;
      const full = cluesFromLoop(g, loopFromRegion(g, inside));
      for (let i = 0; i < cl.length; i++) if (rng() < 0.5 && full[i]! <= 3) cl[i] = full[i]!;
    } else {
      // でたらめな数（解 0 が 多い）
      for (let i = 0; i < cl.length; i++) if (rng() < 0.55) cl[i] = Math.floor(rng() * 4);
    }
    const a = solveCount(g, cl, 100000);
    const b = countB(R, C, cl);
    diffCases++;
    if (b === 0) zeroCases++;
    if (b > 1) multiCases++;
    ok(a.count === b, `突き合わせ ${R}x${C} ${Array.from(cl).join('')}: A=${a.count} B=${b}`);
  }
  ok(zeroCases > 20 && multiCases > 20, `突き合わせに 解 0・複数の例が 足りない: 0=${zeroCases} 複数=${multiCases}`);
  // 領域の判定: 手で 数えられる 例
  const g3 = makeGrid(3, 3);
  ok(regionIsLoop(g3, Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1])) === false, '穴のある領域が 輪になった');
  ok(regionIsLoop(g3, Uint8Array.from([1, 0, 0, 0, 1, 0, 0, 0, 0])) === false, '斜めの領域が 輪になった');
  ok(regionIsLoop(g3, Uint8Array.from([1, 1, 0, 1, 1, 0, 0, 0, 0])) === true, '2×2 の領域が 輪にならない');
}

// ---- 論理 ----
const ruleCount: Partial<Record<RuleId, number>> = {};
const tierLevels: Record<number, number> = {};
for (const l of all) {
  const g = makeGrid(l.r, l.c);
  const cl = parseClues(l);
  const loop = parseLoop(l.loop);
  const conf = WORLD_CONF[l.wi]!;
  const tr = solveLogic(g, cl, 6);
  ok(tr.solved, `${l.id}: 手筋だけで 解けない`);
  ok(tr.steps.length === l.steps, `${l.id}: 手数 ${tr.steps.length} ≠ ${l.steps}`);
  const need = Math.max(...tr.steps.map((s) => s.tier));
  ok(need === l.tier && need === conf.tier, `${l.id}: 必要な段 ${need} / 記録 ${l.tier} / 設計 ${conf.tier}`);
  tierLevels[need] = (tierLevels[need] ?? 0) + 1;
  if (conf.tier > 1) ok(!solveLogic(g, cl, conf.tier - 1).solved, `${l.id}: 1 つ低い段でも 解ける（新しい手筋が 要らない）`);
  for (const s of tr.steps) {
    ruleCount[s.id] = (ruleCount[s.id] ?? 0) + 1;
    for (const [e, v] of s.set) ok(v === (loop[e] === LINE ? LINE : CROSS), `${l.id}: 手筋 ${s.id} が 答えと ちがう辺を 決めた`);
    ok(s.set.length > 0 && s.why.length > 0 && s.name === RULE_NAME[s.id], `${l.id}: 手筋の 説明が 空`);
  }
  if (l.k === 0) for (const m of conf.must) ok(tr.steps.some((s) => s.id === m), `${l.id}: 1 面目の道すじに ${m} が ない`);
  const looks = tr.steps.filter((s) => s.id === 'look').length;
  ok(looks <= (conf.looks?.[l.k] ?? 0), `${l.id}: 先読み ${looks} 回が 上限を こえた`);
}

// ---- ヒント: 空から・途中から ----
const hintRun = (l: (typeof all)[number], st0: Uint8Array, label: string): number => {
  const g = makeGrid(l.r, l.c);
  const cl = parseClues(l);
  const loop = parseLoop(l.loop);
  const st = st0.slice();
  let n = 0;
  for (; n < 400 && !isSolved(g, cl, st); n++) {
    const s = findStep(g, cl, st, 6);
    if (!s) {
      ok(false, `${l.id} ${label}: ヒントが 尽きた（${n} 手）`);
      return n;
    }
    for (const [e, v] of s.set) {
      ok(st[e] === UNK, `${l.id} ${label}: 決まった辺を また 決めた`);
      ok(v === (loop[e] === LINE ? LINE : CROSS), `${l.id} ${label}: ヒントが 答えと ちがう（${s.id}）`);
      st[e] = v;
    }
  }
  ok(isSolved(g, cl, st), `${l.id} ${label}: ヒントを 全部 たどっても 解けない`);
  return n;
};
let partialRuns = 0;
for (const l of all) {
  const g = makeGrid(l.r, l.c);
  const loop = parseLoop(l.loop);
  const n = hintRun(l, new Uint8Array(g.nE), '空から');
  ok(n === l.steps, `${l.id}: ヒント手数 ${n} ≠ ${l.steps}`);
  const rng = mulberry32(l.seed ^ 0x5bd1e995);
  for (const p of [0.15, 0.4]) {
    const st = new Uint8Array(g.nE);
    for (let e = 0; e < g.nE; e++) if (rng() < p) st[e] = loop[e] === LINE ? LINE : CROSS;
    if (isSolved(g, parseClues(l), st)) continue;
    hintRun(l, st, `途中 ${p}`);
    partialRuns++;
  }
}

// ---- 難度: ワールド内でも ワールドを またいでも 下がらない（盤・段・手数）----
worlds.forEach((w, wi) => {
  for (let k = 1; k < w.levels.length; k++) {
    const a = w.levels[k - 1]!;
    const b = w.levels[k]!;
    ok(a.r * a.c <= b.r * b.c, `${b.id}: 盤が 前の面より 小さい`);
    ok(a.tier <= b.tier, `${b.id}: 手筋の段が 下がった`);
    ok(a.steps <= b.steps, `${b.id}: ヒント数 ${b.steps} < ${a.steps}`);
  }
  if (wi > 0) {
    const pv = worlds[wi - 1]!.levels.at(-1)!;
    const f = w.levels[0]!;
    ok(pv.tier <= f.tier, `W${wi + 1}: 段が 前のワールドより 下がった`);
    ok(pv.steps <= f.steps, `${f.id}: 手数 ${f.steps} が 前のワールドの 最後 ${pv.steps} より 少ない`);
    ok(pv.r * pv.c <= f.r * f.c, `${f.id}: 盤が 前のワールドの 最後より 小さい`);
  }
});

// ---- 保存・素材 ----
{
  const storage = readFileSync('src/ui/storage.ts', 'utf8');
  const keys = [...storage.matchAll(/'([a-z]+:[^']*)'/g)].map((m) => m[1]!);
  ok(keys.length >= 3 && keys.every((k) => k.startsWith('sanpo:')), `保存キーが sanpo: で 始まらない: ${keys.join(',')}`);
  const files = readdirSync('public');
  ok(files.every((f) => /\.(png|webmanifest)$/.test(f)), `public に 想定外の ファイル: ${files.join(',')}`);
  const sfx = readFileSync('src/ui/sfx.ts', 'utf8');
  ok(/has\('mute'\)/.test(sfx) && /AudioContext/.test(sfx) && !/\.(mp3|wav|ogg)/.test(sfx), '効果音は WebAudio の合成で ?mute に 対応する');
}

// ---- 再現 ----
for (let wi = 0; wi < 8; wi++) {
  const again = generateWorld(wi, false, wi === 0 ? 0 : worlds[wi - 1]!.levels.at(-1)!.steps);
  ok(JSON.stringify(again) === JSON.stringify(worlds[wi]!.levels), `W${wi + 1}: 生成器を 回し直すと 面が ちがう`);
}

// ---- 結果 ----
console.log(`\n面 ${all.length}・盤 ${Math.min(...sizes.map(([r, c]) => r * c))}〜${Math.max(...sizes.map(([r, c]) => r * c))} マス・A と B の 突き合わせ ${diffCases} 件（解 0: ${zeroCases} / 複数: ${multiCases}）・途中からのヒント ${partialRuns} 回`);
console.log('段別の面数（その段が 要る面）:', Object.entries(tierLevels).map(([t, n]) => `段${t}=${n}`).join(' '));
console.log('手筋の 使われた 回数:', Object.entries(ruleCount).map(([id, n]) => `${RULE_NAME[id as RuleId]}=${n}`).join(' / '));
console.log('ワールド ごとの 手数:', worlds.map((w) => w.levels.map((l) => l.steps).join('/')).join(' | '));
console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (fails) {
  console.error(`\n${fails} 件 失敗`);
  process.exit(1);
}
console.log('OK: 全部 通りました');
