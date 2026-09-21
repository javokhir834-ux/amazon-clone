// Convert a PNG frame sequence to JPEG using Chromium's own encoder.
// Needed because the ffmpeg bundled with Playwright is a stripped build with
// NO PNG decoder — it can only decode mjpeg.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { loadPlaywright, launch } from './playwright-loader.mjs';

const IN = process.argv[2];
const OUT = process.argv[3];
const Q = parseFloat(process.argv[4] || '0.93');
if (!IN || !OUT) { console.error('usage: png-to-jpeg.mjs <in-dir> <out-dir> [quality]'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const files = readdirSync(IN).filter(f => f.endsWith('.png')).sort();
console.log(`converting ${files.length} frames -> jpeg q=${Q}`);

const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');

const t0 = Date.now();
for (let i = 0; i < files.length; i++) {
  const b64 = readFileSync(`${IN}/${files[i]}`).toString('base64');
  const jpeg = await page.evaluate(async ([data, q]) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.getElementById('c');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return c.toDataURL('image/jpeg', q);
  }, [b64, Q]);
  writeFileSync(`${OUT}/${files[i].replace(/\.png$/, '.jpg')}`,
    Buffer.from(jpeg.split(',')[1], 'base64'));
  if (i % 50 === 0) console.log(`  ${i + 1}/${files.length}`);
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
await browser.close();
