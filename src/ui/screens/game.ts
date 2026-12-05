import { findStep } from '../../deduce.ts';
import { compiled, getLevel, nextLevelId, worldIndexOf, ALL_LEVELS } from '../../levels.ts';
import { CROSS, LINE, UNK, countState, isSolved, loopPoints, parseLoop, starsOf } from '../../logic.ts';
import { WORLD_CONF } from '../../worlds.ts';
import { INK, catHead, pawPath } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const iconCross = (): string =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18"/></svg>';
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

const PAD_WIDE = 16; // 盤のふち（px）。ふちの辺も 指で押せるように、ふちの外側も 判定に入れる
const PAD_TIGHT = 12;
const SLOP = 14; // 盤の外がわ（px）。ここまでは ふちの辺を 押したことにする
const DRAG = 7; // タップとドラッグを分ける距離（px）
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NEXT: Record<number, number> = { [UNK]: LINE, [LINE]: CROSS, [CROSS]: UNK };
// ×モード: 線は ひかず、×だけを ふやす・けす（線 → まだ）
const NEXT_X: Record<number, number> = { [UNK]: CROSS, [LINE]: UNK, [CROSS]: UNK };
const HISTORY_MAX = 80; // 保存する 取り消しの 手数

interface Op {
  e: number;
  from: number;
  to: number;
}

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const { g, clues } = compiled(level);
  const { R, C } = g;
  const answer = parseLoop(level.loop);
  const wi = worldIndexOf(level.id);
  const conf = WORLD_CONF[wi]!;
  const next = nextLevelId(level.id);
  const nClue = clues.reduce((n, v) => n + (v > 0 ? 1 : 0), 0); // 0 は 数に入れない（最初から 線なしが 決まっているので）

  let st = new Uint8Array(g.nE);
  let hints = 0;
  let hintKey = '';
  let hintShown = false;
  let history: Op[][] = [];
  let cleared = false;
  let crossMode = false;
  let disposed = false;
  let bc = 48;
  let pad = PAD_WIDE;
  let baseMsg = level.id.endsWith('-1') ? conf.teach : '';
  let lastBad = 0;
  let raf = 0;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  // ---- DOM ----
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">足あと</span><span class="stat-num prints">0</span><span class="stat-label">/ ${nClue}</span></span>
          <span class="stat"><span class="stat-label">ヒント</span><span class="stat-num hints">0</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="board" role="img" aria-label="${R} 行 ${C} 列の盤。点をつないで 1 本の輪を作る"></div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し" disabled>${iconReset()}</button>
        <button class="tool cross-btn" type="button" aria-label="×モード（線なしの印をつける）" aria-pressed="false">${iconCross()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">さんぽかんせい！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const boardEl = q('.board');
  const boardWrap = q('.board-wrap');
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const retryBtn = q<HTMLButtonElement>('.retry-btn');
  const crossBtn = q<HTMLButtonElement>('.cross-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  // ---- 盤（SVG）。大きさは JS が決めて、座標は盤の左上が (0,0) ----
  const X = (c: number): number => pad + c * bc;
  const Y = (r: number): number => pad + r * bc;
  const ptXY = (p: number): [number, number] => [X(p % (C + 1)), Y(Math.floor(p / (C + 1)))];
  const edgeXY = (e: number): [number, number, number, number] => {
    if (e < g.nH) {
      const r = Math.floor(e / C);
      const c = e % C;
      return [X(c), Y(r), X(c + 1), Y(r)];
    }
    const k = e - g.nH;
    const r = Math.floor(k / (C + 1));
    const c = k % (C + 1);
    return [X(c), Y(r), X(c), Y(r + 1)];
  };
  let edgeG: SVGGElement[] = [];
  let clueG: (SVGGElement | null)[] = [];
  let ptC: SVGCircleElement[] = [];
  let hoverEl: SVGLineElement | null = null;
  let hintG: SVGGElement | null = null;
  let winG: SVGGElement | null = null;
  let trailG: SVGGElement | null = null;

  const build = (): void => {
    const W = C * bc + 2 * pad;
    const H = R * bc + 2 * pad;
    const lw = Math.max(5, Math.round(bc * 0.15));
    const dr = Math.max(3, bc * 0.07);
    let insideRects = '';
    let cells = '';
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        cells += `<rect class="cellbg${(r + c) % 2 ? ' alt' : ''}" x="${X(c)}" y="${Y(r)}" width="${bc}" height="${bc}"/>`;
        insideRects += `<rect class="inside" data-c="${r * C + c}" x="${X(c)}" y="${Y(r)}" width="${bc}" height="${bc}"/>`;
      }
    let edges = '';
    const a = Math.max(4, bc * 0.13);
    for (let e = 0; e < g.nE; e++) {
      const [x1, y1, x2, y2] = edgeXY(e);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      edges +=
        `<g class="edge s0" data-e="${e}"><line class="guide" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` +
        `<line class="ln" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${lw}"/>` +
        `<path class="xm" d="M${mx - a} ${my - a} L${mx + a} ${my + a} M${mx - a} ${my + a} L${mx + a} ${my - a}"/></g>`;
    }
    let cl = '';
    for (let c = 0; c < clues.length; c++) {
      const n = clues[c]!;
      if (n < 0) continue;
      const cx = X(c % C) + bc / 2;
      const cy = Y(Math.floor(c / C)) + bc / 2;
      cl +=
        `<g class="clue" data-c="${c}" transform="translate(${cx} ${cy}) scale(${bc})"><g class="paw" transform="scale(1.18)">${pawPath('#f4e2cf')}</g>` +
        `<circle class="ring" r="0.43" fill="none"/><text class="num" y="0.16" text-anchor="middle">${n}</text></g>`;
    }
    let pts = '';
    for (let p = 0; p < g.nP; p++) {
      const [x, y] = ptXY(p);
      pts += `<circle class="pt" cx="${x}" cy="${y}" r="${dr}" fill="${INK}"/>`;
    }
    boardEl.style.width = `${W}px`;
    boardEl.style.height = `${H}px`;
    boardEl.innerHTML =
      `<svg class="bsvg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<g class="cells">${cells}</g><g class="insides">${insideRects}</g><g class="edges">${edges}</g><g class="prints-trail"></g>` +
      `<g class="clues">${cl}</g><g class="pts">${pts}</g><line class="hover" x1="0" y1="0" x2="0" y2="0" stroke-width="${lw + 6}"/>` +
      `<g class="hintg"></g><g class="wing"></g></svg>`;
    edgeG = Array.from(boardEl.querySelectorAll<SVGGElement>('.edge'));
    clueG = Array.from({ length: clues.length }, () => null);
    boardEl.querySelectorAll<SVGGElement>('.clue').forEach((el) => (clueG[Number(el.dataset.c)] = el));
    ptC = Array.from(boardEl.querySelectorAll<SVGCircleElement>('.pt'));
    hoverEl = boardEl.querySelector<SVGLineElement>('.hover');
    hintG = boardEl.querySelector<SVGGElement>('.hintg');
    winG = boardEl.querySelector<SVGGElement>('.wing');
    trailG = boardEl.querySelector<SVGGElement>('.prints-trail');
  };

  const layout = (): void => {
    const Wp = boardWrap.clientWidth;
    const Hp = boardWrap.clientHeight;
    const fit = (pd: number): number => Math.floor(Math.min((Wp - 2 * pd - 12) / C, (Hp - 2 * pd - 12) / R, 88));
    pad = PAD_WIDE;
    bc = fit(pad);
    if (bc < 40) {
      pad = PAD_TIGHT;
      bc = Math.max(fit(pad), 24);
    }
    build();
    paint();
    if (cleared) showSolved(false);
  };

  // ---- 表示 ----
  const paint = (): void => {
    const cn = countState(g, st);
    let bad = 0;
    for (let e = 0; e < g.nE; e++) {
      const s = st[e]!;
      const el = edgeG[e]!;
      el.setAttribute('class', `edge s${s}`);
    }
    let prints = 0;
    for (let c = 0; c < clues.length; c++) {
      const n = clues[c]!;
      const el = clueG[c];
      if (n < 0 || !el) continue;
      const l = cn.cl[c]!;
      const u = cn.cu[c]!;
      const isBad = l > n || l + u < n;
      const ok = l === n && (n > 0 || u === 0);
      if (ok && n > 0) prints++;
      if (isBad) bad++;
      el.setAttribute('class', `clue${ok ? ' ok' : ''}${isBad ? ' bad' : ''}`);
    }
    for (let p = 0; p < g.nP; p++) {
      const isBad = cn.pl[p]! > 2 || (cn.pl[p] === 1 && cn.pu[p] === 0);
      if (isBad) bad++;
      ptC[p]!.setAttribute('class', `pt${isBad ? ' bad' : ''}`);
    }
    if (bad > lastBad && !cleared) sfx.wrong();
    lastBad = bad;
    q('.prints').textContent = String(prints);
    q('.hints').textContent = String(hints);
    boardEl.classList.toggle('has-bad', bad > 0);
    const any = st.some((v) => v !== UNK);
    undoBtn.disabled = history.length === 0 || cleared;
    retryBtn.disabled = !any || cleared;
  };
  const setMsg = (m: string, isHint = false): void => {
    msgEl.textContent = m;
    msgEl.classList.toggle('hint', isHint);
    if (isHint) srEl.textContent = m;
  };

  // ---- 保存 ----
  const stateStr = (): string => Array.from(st).join('');
  const persist = (): void => {
    if (cleared) return;
    if (!st.some((v) => v !== UNK) && hints === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { s: stateStr(), h: hints, u: history.slice(-HISTORY_MAX).map((grp) => grp.flatMap((o) => [o.e, o.from, o.to])) });
  };
  const restore = (): void => {
    const saved = deps.store.progress(level.id);
    if (!saved) return;
    if (saved.s.length !== g.nE || !/^[012]+$/.test(saved.s) || !Number.isInteger(saved.h) || saved.h < 0) return deps.store.dropSave(level.id);
    const t = Uint8Array.from(saved.s, (ch) => Number(ch));
    if (isSolved(g, clues, t)) return deps.store.dropSave(level.id);
    st = t;
    hints = saved.h;
    // 取り消しの 履歴も 戻す（今の状態と つじつまが 合わなければ 捨てる）
    if (Array.isArray(saved.u)) {
      const hs: Op[][] = [];
      let consistent = true;
      for (const grp of saved.u) {
        if (!Array.isArray(grp) || grp.length % 3 !== 0) {
          consistent = false;
          break;
        }
        const ops: Op[] = [];
        for (let i = 0; i < grp.length; i += 3) {
          const [e, from, to] = [grp[i]!, grp[i + 1]!, grp[i + 2]!];
          if (!Number.isInteger(e) || e < 0 || e >= g.nE || ![0, 1, 2].includes(from) || ![0, 1, 2].includes(to)) consistent = false;
          ops.push({ e, from, to });
        }
        hs.push(ops);
      }
      if (consistent) {
        // 履歴を 終わりから たどって、各手の「後」が そのときの 状態と 合うか
        const cur = new Uint8Array(t);
        for (let i = hs.length - 1; i >= 0 && consistent; i--) {
          const ops = hs[i]!;
          for (let j = ops.length - 1; j >= 0; j--) {
            if (cur[ops[j]!.e] !== ops[j]!.to) consistent = false;
            cur[ops[j]!.e] = ops[j]!.from;
          }
        }
      }
      if (consistent) history = hs;
    }
  };

  // ---- ヒント ----
  const clearHint = (): void => {
    if (!hintShown) return;
    if (hintG) hintG.innerHTML = '';
    hintShown = false;
    setMsg(baseMsg);
  };
  const doHint = (): void => {
    if (cleared) return;
    clearHint();
    const key = stateStr();
    const ns = 'http://www.w3.org/2000/svg';
    void ns;
    let html = '';
    let text = '';
    // まず まちがい（答えと ちがう印）
    const wrong: number[] = [];
    for (let e = 0; e < g.nE; e++) if ((st[e] === LINE && answer[e] !== LINE) || (st[e] === CROSS && answer[e] === LINE)) wrong.push(e);
    if (wrong.length) {
      for (const e of wrong) {
        const [x1, y1, x2, y2] = edgeXY(e);
        html += `<line class="hint-bad" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      }
      text = `間違い: ${wrong.length} か所。${st[wrong[0]!] === LINE ? '線がいらない所' : '×が違う所（本当は線）'}に印が出ているよ`;
    } else {
      const step = findStep(g, clues, st, 6);
      if (!step) {
        setMsg('いまの手筋では進めない。一つ戻してみよう', true);
        return;
      }
      for (const [e, v] of step.set) {
        const [x1, y1, x2, y2] = edgeXY(e);
        html += `<line class="hint-edge ${v === LINE ? 'to-line' : 'to-x'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        if (v === CROSS) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const a = Math.max(4, bc * 0.13);
          html += `<path class="hint-x" d="M${mx - a} ${my - a} L${mx + a} ${my + a} M${mx - a} ${my + a} L${mx + a} ${my - a}"/>`;
        }
      }
      for (const c of step.cells) {
        const x = X(c % C);
        const y = Y(Math.floor(c / C));
        html += `<rect class="hint-cell" x="${x + 2}" y="${y + 2}" width="${bc - 4}" height="${bc - 4}" rx="${Math.round(bc * 0.2)}"/>`;
      }
      for (const p of step.pts) {
        const [x, y] = ptXY(p);
        html += `<circle class="hint-pt" cx="${x}" cy="${y}" r="${Math.round(bc * 0.16)}"/>`;
      }
      text = `${step.name}: ${step.why}`;
    }
    if (hintG) hintG.innerHTML = html;
    hintShown = true;
    if (key !== hintKey) {
      hints++;
      hintKey = key;
    }
    sfx.hint();
    setMsg(text, true);
    paint();
    persist();
  };

  // ---- 辺の変更 ----
  const apply = (ops: Op[], e: number, to: number): void => {
    const from = st[e]!;
    if (from === to) return;
    st[e] = to;
    ops.push({ e, from, to });
    const el = edgeG[e];
    if (el) el.setAttribute('class', `edge s${to}`);
  };
  const feedback = (to: number, n: number): void => {
    if (to === LINE) sfx.line(n);
    else if (to === CROSS) sfx.cross();
    else sfx.erase();
  };

  // ---- 指の下の辺（盤の外がわも ふちの辺に 吸着）----
  const nearestEdge = (px: number, py: number): number => {
    const u0 = (px - pad) / bc;
    const v0 = (py - pad) / bc;
    const cx = Math.max(0, Math.min(C - 1, Math.floor(u0)));
    const cy = Math.max(0, Math.min(R - 1, Math.floor(v0)));
    const u = Math.max(0, Math.min(1, u0 - cx));
    const v = Math.max(0, Math.min(1, v0 - cy));
    const cand: [number, number][] = [
      [v, cy * C + cx], // 上
      [1 - v, (cy + 1) * C + cx], // 下
      [u, g.nH + cy * (C + 1) + cx], // 左
      [1 - u, g.nH + cy * (C + 1) + cx + 1], // 右
    ];
    let best = cand[0]!;
    for (const c of cand) if (c[0] < best[0]) best = c;
    return best[1];
  };
  const toBoard = (ev: PointerEvent): [number, number] => {
    const r = boardEl.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  };
  const inside = (x: number, y: number): boolean =>
    x >= pad - SLOP && y >= pad - SLOP && x <= pad + C * bc + SLOP && y <= pad + R * bc + SLOP;
  const showHover = (e: number): void => {
    if (!hoverEl) return;
    if (e < 0) {
      hoverEl.style.opacity = '0';
      return;
    }
    const [x1, y1, x2, y2] = edgeXY(e);
    hoverEl.setAttribute('x1', String(x1));
    hoverEl.setAttribute('y1', String(y1));
    hoverEl.setAttribute('x2', String(x2));
    hoverEl.setAttribute('y2', String(y2));
    hoverEl.style.opacity = '1';
  };

  // ---- 入力 ----
  // タップ = 指を 離した 位置の いちばん 近い辺を（まだ → 線 → × → まだ）。離す前に 指を ずらせば 狙いを 直せる（辺が ふちどりで 見える）。
  // なぞる = 点から 点へ 指に ついてくる。最初に 通った辺と 同じ状態の辺だけ、同じ印に かえる。
  //   辺ではなく「いちばん近い点」を たどるので、指が 線から 少し ずれても 横道の辺は 引かない。
  let gid = -1;
  let gx = 0;
  let gy = 0;
  let gFrom = -1;
  let gTo = 0;
  let gOps: Op[] = [];
  let gCross = false;
  let dragged = false;
  let head = -1; // なぞりの 先頭の 点
  let tapEdge = -1;
  let nDrawn = 0;
  const nextOf = (s0: number): number => (gCross ? NEXT_X : NEXT)[s0]!;
  const nearestPoint = (px: number, py: number): number => {
    const c = Math.max(0, Math.min(C, Math.round((px - pad) / bc)));
    const r = Math.max(0, Math.min(R, Math.round((py - pad) / bc)));
    return r * (C + 1) + c;
  };
  const edgeBetween = (a: number, b: number): number => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const r = Math.floor(lo / (C + 1));
    const c = lo % (C + 1);
    return hi - lo === 1 ? r * C + c : g.nH + r * (C + 1) + c;
  };
  const dist2 = (p: number, x: number, y: number): number => {
    const [px, py] = ptXY(p);
    return (px - x) ** 2 + (py - y) ** 2;
  };
  const drawStep = (a: number, b: number): void => {
    const e = edgeBetween(a, b);
    if (gFrom < 0) {
      gFrom = st[e]!;
      gTo = nextOf(gFrom);
    }
    if (st[e] === gFrom) {
      apply(gOps, e, gTo);
      feedback(gTo, nDrawn++);
    }
  };
  const followTo = (x: number, y: number): void => {
    // 先頭の 点から 指に いちばん近い点まで、1 マスずつ たどる（斜めに 飛んだときは 指の 動きの 大きい軸から）
    let v = nearestPoint(x, y);
    // ちょうど 境目で ちらつかない ように、今の点より 少し 近づいたときだけ 動く
    if (v !== head && dist2(head, x, y) - dist2(v, x, y) < bc * bc * 0.12) v = head;
    for (let guard = 0; guard < 64 && head !== v; guard++) {
      const hr = Math.floor(head / (C + 1));
      const hc = head % (C + 1);
      const vr = Math.floor(v / (C + 1));
      const vc = v % (C + 1);
      const [hx, hy] = ptXY(head);
      const horizontal = vc !== hc && (vr === hr || Math.abs(x - hx) >= Math.abs(y - hy));
      const nx = horizontal ? head + Math.sign(vc - hc) : head + Math.sign(vr - hr) * (C + 1);
      drawStep(head, nx);
      head = nx;
    }
  };
  const onDown = (ev: PointerEvent): void => {
    if (cleared || gid >= 0 || (ev.pointerType === 'mouse' && ev.button > 2)) return;
    if ((ev.target as HTMLElement).closest('.overlay')) return;
    const [x, y] = toBoard(ev);
    if (!inside(x, y)) return;
    ev.preventDefault();
    gid = ev.pointerId;
    gx = x;
    gy = y;
    dragged = false;
    gOps = [];
    gFrom = -1;
    nDrawn = 0;
    gCross = crossMode || (ev.pointerType === 'mouse' && ev.button === 2);
    clearHint();
    tapEdge = nearestEdge(x, y);
    showHover(tapEdge);
    try {
      boardWrap.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const onMove = (ev: PointerEvent): void => {
    const [x, y] = toBoard(ev);
    if (ev.pointerId !== gid) {
      if (ev.pointerType === 'mouse' && !cleared) showHover(inside(x, y) ? nearestEdge(x, y) : -1);
      return;
    }
    if (!dragged) {
      if (Math.hypot(x - gx, y - gy) < DRAG) {
        // まだ タップ: 指を ずらして 狙いを 直せる
        tapEdge = nearestEdge(x, y);
        showHover(tapEdge);
        return;
      }
      dragged = true;
      head = nearestPoint(gx, gy);
      showHover(-1);
    }
    followTo(x, y);
    paint();
  };
  const endGesture = (ev: PointerEvent): void => {
    if (ev.pointerId !== gid) return;
    gid = -1;
    showHover(-1);
    if (ev.type === 'pointercancel') {
      // 途中で 取り上げられた（ピンチ・システムの ジェスチャ）: やりかけを 元に戻す
      for (let i = gOps.length - 1; i >= 0; i--) st[gOps[i]!.e] = gOps[i]!.from;
      gOps = [];
      paint();
      return;
    }
    if (!dragged && tapEdge >= 0) {
      gFrom = st[tapEdge]!;
      gTo = nextOf(gFrom);
      apply(gOps, tapEdge, gTo);
      feedback(gTo, 0);
    }
    if (gOps.length) {
      history.push(gOps);
      gOps = [];
      persist();
    }
    paint();
    if (isSolved(g, clues, st)) win();
  };
  boardWrap.addEventListener('pointerdown', onDown);
  boardWrap.addEventListener('pointermove', onMove);
  boardWrap.addEventListener('pointerup', endGesture);
  boardWrap.addEventListener('pointercancel', endGesture);
  boardWrap.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse' && gid < 0) showHover(-1);
  });
  boardWrap.addEventListener('contextmenu', (ev) => ev.preventDefault());
  // iOS Safari: ピンチで ページが ふくらまない ように
  const noGesture = (ev: Event): void => ev.preventDefault();
  root.addEventListener('gesturestart', noGesture);

  // ---- 元に戻す・やりなおし ----
  const doUndo = (): void => {
    if (cleared || !history.length) return;
    clearHint();
    const ops = history.pop()!;
    for (let i = ops.length - 1; i >= 0; i--) st[ops[i]!.e] = ops[i]!.from;
    sfx.back();
    paint();
    persist();
  };
  const doReset = (): void => {
    if (cleared || !st.some((v) => v !== UNK)) return;
    clearHint();
    const ops: Op[] = [];
    for (let e = 0; e < g.nE; e++) if (st[e] !== UNK) ops.push({ e, from: st[e]!, to: UNK });
    ops.forEach((o) => (st[o.e] = UNK));
    history.push(ops);
    sfx.back();
    paint();
    persist();
  };

  // ---- クリア: 輪の内がわに ひろがる色・猫が 輪を さんぽ ----
  const showSolved = (animate: boolean): void => {
    const pts = loopPoints(g, st);
    if (!pts || !winG) return;
    // 内側のマス（左の 縦の線の数が 奇数）
    boardEl.querySelectorAll<SVGRectElement>('.inside').forEach((rc) => {
      const c = Number(rc.dataset.c);
      const r = Math.floor(c / C);
      const col = c % C;
      let n = 0;
      for (let k = 0; k <= col; k++) if (st[g.nH + r * (C + 1) + k] === LINE) n++;
      rc.classList.toggle('in', n % 2 === 1);
    });
    boardEl.classList.add('win');
    const xy = pts.map((p) => ptXY(p));
    const n = xy.length;
    const size = bc * 0.78;
    if (trailG) trailG.innerHTML = '';
    winG.innerHTML = `<g class="cat" transform="translate(${xy[0]![0]} ${xy[0]![1]}) scale(${size})">${catHead()}</g>`;
    const trail = trailG!; // 足あとは 数字の 下（数字が 読める）
    const cat = winG.querySelector<SVGGElement>('.cat')!;
    const pawAt = (i: number): void => {
      const [x1, y1] = xy[i]!;
      const [x2, y2] = xy[(i + 1) % n]!;
      const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 90;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const side = i % 2 ? 1 : -1;
      const ox = (-(y2 - y1) / bc) * side * bc * 0.2;
      const oy = ((x2 - x1) / bc) * side * bc * 0.2;
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      el.setAttribute('transform', `translate(${mx + ox} ${my + oy}) rotate(${ang}) scale(${bc * 0.5})`);
      el.setAttribute('class', 'trail-paw');
      el.innerHTML = pawPath('#c9835a');
      trail.appendChild(el);
    };
    const finish = (): void => {
      cat.setAttribute('transform', `translate(${xy[0]![0]} ${xy[0]![1]}) scale(${size})`);
      later(() => {
        const s = starsOf(hints);
        q('.message-stars').innerHTML = stars(s);
        q('.message-sub').textContent = hints === 0 ? 'ヒントなしで 1 周！' : `ヒント ${hints} 回`;
        q('.game-message').hidden = false;
      }, animate ? (reduced() ? 800 : 700) : 0); // 完成した輪を 見せてから ダイアログ
    };
    if (!animate) {
      for (let i = 0; i < n; i++) pawAt(i);
      cat.setAttribute('transform', `translate(${xy[0]![0]} ${xy[0]![1]}) scale(${size})`);
      return;
    }
    if (reduced()) {
      for (let i = 0; i < n; i++) pawAt(i);
      finish();
      return;
    }
    const dur = Math.min(3600, Math.max(1800, n * 130));
    const t0 = performance.now();
    let placed = 0;
    const frame = (now: number): void => {
      raf = 0;
      if (disposed) return;
      const t = Math.min(1, (now - t0) / dur);
      const f = t * n;
      const i = Math.min(n - 1, Math.floor(f));
      const k = f - i;
      const [ax, ay] = xy[i]!;
      const [bx, by] = xy[(i + 1) % n]!;
      cat.setAttribute('transform', `translate(${ax + (bx - ax) * k} ${ay + (by - ay) * k}) scale(${size})`);
      while (placed < Math.floor(f)) pawAt(placed++);
      if (t < 1) raf = requestAnimationFrame(frame);
      else {
        while (placed < n) pawAt(placed++);
        finish();
      }
    };
    raf = requestAnimationFrame(frame);
    // タブが裏に回って フレームが来なくても 必ず 終わらせる
    later(() => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        while (placed < n) pawAt(placed++);
        finish();
      }
    }, dur + 600);
  };
  const win = (): void => {
    cleared = true;
    clearHint();
    sfx.clear();
    deps.store.record(level.id, starsOf(hints));
    setMsg('');
    paint();
    showSolved(true);
  };

  restore();
  layout();
  setMsg(baseMsg);
    paint();
  const ro = new ResizeObserver(() => layout());
  ro.observe(boardWrap);

  // ---- ツール ----
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) doUndo();
    else if (t.closest('.retry-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.cross-btn')) {
      crossMode = !crossMode;
      crossBtn.setAttribute('aria-pressed', String(crossMode));
      crossBtn.classList.toggle('on', crossMode);
      baseMsg = crossMode ? '×モード: タップ・なぞりで「ここは線なし」の印をつける' : level.id.endsWith('-1') ? conf.teach : '';
      setMsg(baseMsg);
    }
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropSave(level.id);
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);

  const onKey = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (document.querySelector('.overlay:not([hidden])')) return;
    if (ev.key === 'z') doUndo();
    else if (ev.key === 'h') doHint();
  };
  document.addEventListener('keydown', onKey);

  // 画面の確認用（?debug で盤の状態を読める）
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__game = {
      level,
      state: () => ({ st: stateStr(), hints, cleared }),
      layout: () => ({ bc, pad }),
      answer: () => level.loop,
      nE: g.nE,
      edgeClient: (e: number) => {
        const [x1, y1, x2, y2] = edgeXY(e);
        const r = boardEl.getBoundingClientRect();
        return { x: r.left + (x1 + x2) / 2, y: r.top + (y1 + y2) / 2 };
      },
    };
  }

  return () => {
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    timers.forEach((t) => window.clearTimeout(t));
    root.removeEventListener('click', onClick);
    root.removeEventListener('gesturestart', noGesture);
    document.removeEventListener('keydown', onKey);
  };
}
