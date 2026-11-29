// 遊びかた・設定・開発者メニュー。素の DOM で、開くときに作って body に足し、閉じるときに外す。
import { isOn, setOn } from './sfx.ts';
import type { Progress } from './storage.ts';

function openSheet(body: string, wire?: (root: HTMLElement, close: () => void) => void): void {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="sheet">${body}</div>`;
  document.body.appendChild(overlay);
  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    if (t === overlay || t.closest('.sheet-close')) close();
  });
  wire?.(overlay, close);
}

export function openHelpSheet(): void {
  openSheet(
    `<h2 class="sheet-title">遊びかた</h2>
     <ul class="help-list">
       <li>点と点の あいだを タップして <b>線</b> を ひく。もう 1 回で <b>×</b>（ここは 線なし）、もう 1 回で もとに もどる。なぞると まとめて ひける（1 回の なぞり ＝ ひとつもどす 1 回ぶん）。</li>
       <li>下の <b>×</b> ボタンを 押すと ×モード。タップ・なぞりで ×だけを 入れたり けしたり できる（パソコンは 右クリックでも）。</li>
       <li>ぜんぶの 線で、<b>ぐるっと 1 つの 輪</b> を つくる。わかれたり 行き止まりに なったり しないよ。</li>
       <li>マスの <b>数</b> は、そのマスを かこむ 線の 本数。数の ない マスは いくつでも いい。</li>
       <li>数が ちょうどに なると 足あとが こい色に。多すぎ・足りない所は 点線の わで 知らせるよ。</li>
       <li>ワールドごとに 新しい 手筋（コツ）を 1 面目で おしえるよ。</li>
       <li>こまったら ヒント。つぎに 決められる 辺と、その理由を 見せるよ（使うと ★が へる）。</li>
     </ul>
     <button class="sheet-btn sheet-close" type="button">とじる</button>`,
  );
}

export function openSettingsSheet(): void {
  openSheet(
    `<h2 class="sheet-title">設定</h2>
     <div class="sheet-row static">
       <span>効果音</span>
       <button class="switch mute-toggle" type="button" role="switch" aria-checked="${isOn()}" aria-label="効果音の入切"></button>
     </div>
     <button class="sheet-btn sheet-close" type="button">とじる</button>`,
    (root) => {
      const t = root.querySelector<HTMLButtonElement>('.mute-toggle')!;
      t.addEventListener('click', () => {
        const next = !isOn();
        setOn(next);
        t.setAttribute('aria-checked', String(next));
      });
    },
  );
}

export function openDevSheet(store: Progress, refresh: () => void): void {
  openSheet(
    `<h2 class="sheet-title">テストツール</h2>
     <p class="dev-note">本番では使わない、動作確認用のボタンです。</p>
     <button class="sheet-row unlock-all" type="button">全ステージ開放</button>
     <button class="sheet-row danger clear-all" type="button">きろくを ぜんぶ けす</button>
     <p class="dev-status"></p>
     <button class="sheet-link sheet-close" type="button">とじる</button>`,
    (root) => {
      const status = root.querySelector<HTMLElement>('.dev-status')!;
      root.querySelector('.unlock-all')!.addEventListener('click', () => {
        store.unlockAll();
        status.textContent = '全ステージを開放しました。';
        refresh();
      });
      root.querySelector('.clear-all')!.addEventListener('click', () => {
        if (!window.confirm('きろくを ぜんぶ けしますか？')) return;
        store.clear();
        status.textContent = 'きろくを消しました。';
        refresh();
      });
    },
  );
}
