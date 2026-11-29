// コード製の絵（SVG）。画像ファイルは持たない。
export const INK = '#6b4a3a'; // こげ茶（数字・点）
export const LINE_COLOR = '#e8793a'; // さんぽみち（線）
export const PAW_BG = '#f4e2cf';

/** 足あと（原点が中心、幅 ≒ 0.62 の単位）。数字の土台にも、道に残す足あとにも使う */
export function pawPath(fill: string, extra = ''): string {
  const toes = [
    [-0.235, -0.07, 0.085],
    [-0.085, -0.2, 0.09],
    [0.085, -0.2, 0.09],
    [0.235, -0.07, 0.085],
  ]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`)
    .join('');
  return `${toes}<path d="M0 -0.02 C0.2 -0.02 0.33 0.11 0.3 0.21 C0.27 0.3 0.15 0.27 0 0.27 C-0.15 0.27 -0.27 0.3 -0.3 0.21 C-0.33 0.11 -0.2 -0.02 0 -0.02 Z" fill="${fill}" ${extra}/>`;
}

/** 猫の顔（原点が中心、半径 ≒ 0.5）。さんぽ中の主役 */
export function catHead(): string {
  return (
    `<path d="M-0.42 -0.1 L-0.38 -0.5 L-0.08 -0.3 Z" fill="#f2a055" stroke="#6b4a3a" stroke-width="0.04" stroke-linejoin="round"/>` +
    `<path d="M0.42 -0.1 L0.38 -0.5 L0.08 -0.3 Z" fill="#f2a055" stroke="#6b4a3a" stroke-width="0.04" stroke-linejoin="round"/>` +
    `<path d="M-0.34 -0.14 L-0.32 -0.38 L-0.16 -0.27 Z" fill="#ffc9c0"/><path d="M0.34 -0.14 L0.32 -0.38 L0.16 -0.27 Z" fill="#ffc9c0"/>` +
    `<ellipse cx="0" cy="0.04" rx="0.46" ry="0.38" fill="#f6b266" stroke="#6b4a3a" stroke-width="0.04"/>` +
    `<path d="M-0.05 -0.3 v0.1 M0.05 -0.3 v0.1 M-0.14 -0.28 v0.08 M0.14 -0.28 v0.08" stroke="#d98a3e" stroke-width="0.035" stroke-linecap="round"/>` +
    `<ellipse cx="-0.17" cy="0.02" rx="0.05" ry="0.065" fill="#4a3226"/><ellipse cx="0.17" cy="0.02" rx="0.05" ry="0.065" fill="#4a3226"/>` +
    `<circle cx="-0.15" cy="-0.005" r="0.016" fill="#fff"/><circle cx="0.19" cy="-0.005" r="0.016" fill="#fff"/>` +
    `<path d="M-0.04 0.11 L0.04 0.11 L0 0.15 Z" fill="#e0788a"/>` +
    `<path d="M0 0.15 q-0.05 0.07 -0.11 0.04 M0 0.15 q0.05 0.07 0.11 0.04" fill="none" stroke="#4a3226" stroke-width="0.03" stroke-linecap="round"/>` +
    `<path d="M-0.32 0.1 l-0.14 -0.02 M-0.32 0.15 l-0.14 0.03 M0.32 0.1 l0.14 -0.02 M0.32 0.15 l0.14 0.03" stroke="#6b4a3a" stroke-width="0.022" stroke-linecap="round"/>`
  );
}

/** ホームの絵: 4×3 の盤の 輪を 猫が ぐるっと 歩く（SMIL。動きを減らす設定のときは 止める） */
export function heroSvg(animate: boolean): string {
  const u = 52;
  const ox = 22;
  const oy = 22;
  const P = (c: number, r: number): string => `${ox + c * u} ${oy + r * u}`;
  const pts: [number, number][] = [[1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [0, 1], [0, 0]];
  const d = `M${pts.map(([c, r]) => P(c, r)).join(' L')} Z`;
  let dots = '';
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= 4; c++) dots += `<circle cx="${ox + c * u - 0}" cy="${oy + r * u}" r="3.4" fill="${INK}"/>`;
  const W = ox * 2 + u * 4;
  const H = oy * 2 + u * 3;
  const walk = animate
    ? `<g><g transform="scale(${u * 0.78})">${catHead()}</g><animateMotion dur="9s" repeatCount="indefinite" path="${d}"/></g>`
    : `<g transform="translate(${ox + u} ${oy}) scale(${u * 0.78})">${catHead()}</g>`;
  return (
    `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<rect x="4" y="4" width="${W - 8}" height="${H - 8}" rx="24" fill="#fbf6ea" stroke="#8a7660" stroke-width="6"/>` +
    `<path d="${d}" fill="#fde7c9" stroke="${LINE_COLOR}" stroke-width="9" stroke-linejoin="round"/>` +
    dots +
    walk +
    `</svg>`
  );
}

/** アプリアイコン用の絵（100×100） */
export function iconInner(): string {
  const p = (c: number, r: number): string => `${20 + c * 20} ${26 + r * 18}`;
  const pts: [number, number][] = [[0, 0], [2, 0], [2, 1], [3, 1], [3, 2], [1, 2], [1, 1], [0, 1]];
  const d = `M${pts.map(([c, r]) => p(c, r)).join(' L')} Z`;
  let dots = '';
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= 3; c++) dots += `<circle cx="${20 + c * 20}" cy="${26 + r * 18}" r="2.6" fill="${INK}"/>`;
  return (
    `<rect width="100" height="100" fill="#f6f5ef"/><rect x="6" y="6" width="88" height="88" rx="18" fill="#8a7660"/>` +
    `<rect x="11" y="11" width="78" height="78" rx="13" fill="#fbf6ea"/>` +
    `<path d="${d}" fill="#fde7c9" stroke="${LINE_COLOR}" stroke-width="5" stroke-linejoin="round"/>` +
    dots +
    `<g transform="translate(50 40) scale(26)">${catHead()}</g>`
  );
}
