// アプリアイコン: 猫が 輪の道を さんぽ。  node --experimental-strip-types scripts/build-icons.mjs
import { createRequire } from 'node:module';
import { iconInner } from '../src/ui/art.ts';
const sharp = createRequire(import.meta.url)('sharp');

const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${iconInner()}</svg>`;
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
