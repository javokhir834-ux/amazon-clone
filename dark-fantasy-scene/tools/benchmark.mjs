// Measures real frame cost at each quality level. Reports CPU simulation and
// GPU draw separately, with the GPU forced to finish so the numbers are honest.
import { loadPlaywright, launch } from './playwright-loader.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:8099/index.html';
const sizes = [[1280, 720], [960, 540]];
const qualities = (process.argv[3] || 'low,medium,high').split(',');

const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`${BASE}?quality=${qualities[0]}&hud=0`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__scene && window.__scene.ready, { timeout: 300000 });

console.log('renderer: headless Chromium + SwiftShader (software rasteriser, NO GPU)');
console.log('quality | target     | tris    | draws | sim ms | draw ms | total ms |   fps');
console.log('--------+------------+---------+-------+--------+---------+----------+------');
const results = [];
for (const q of qualities) {
  await page.evaluate((qq) => window.__scene.setQuality(qq), q);
  await page.waitForTimeout(500);
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__scene.step(1 / 30); });
  const r = await page.evaluate(() => window.__scene.benchmark(14));
  results.push(r);
  console.log(
    `${r.quality.padEnd(7)} | ${r.renderTarget.padEnd(10)} | ${String((r.triangles/1000|0)+'k').padStart(7)} | ` +
    `${String(r.drawCalls).padStart(5)} | ${String(r.simMs).padStart(6)} | ${String(r.drawMs).padStart(7)} | ` +
    `${String(r.totalMs).padStart(8)} | ${String(r.fps).padStart(5)}`);
}
console.log('\nJSON:', JSON.stringify(results));
await browser.close();
