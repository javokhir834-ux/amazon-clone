// Close-up renders of the figure, in-engine, to verify the parts line up.
import { writeFileSync, mkdirSync } from 'fs';
import { loadPlaywright, launch } from './playwright-loader.mjs';
const OUT = process.argv[2] || './charshots';
mkdirSync(OUT, { recursive: true });
const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:8099/index.html?quality=medium&hud=0',
  { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__scene && window.__scene.ready, { timeout: 420000 });
await page.evaluate(() => {
  window.__scene.setHud(false);
  window.__scene.setCaptureSize(560, 800);
  window.__scene.placeCharacter(0, 2.0, Math.PI);
});
// walk in place so the gait, cloth and flame arm are all in motion
await page.evaluate(() => { for (let i = 0; i < 90; i++) window.__scene.step(1 / 30); });

const info = await page.evaluate(() => {
  const s = window.__scene;
  return s.debugCharacter ? s.debugCharacter() : null;
});
console.log('debug:', JSON.stringify(info));

const views = [
  ['rear',  [0.05, 1.30, 5.4], [0.0, 0.95, 2.0]],
  ['three', [2.55, 1.40, 4.9], [0.0, 0.95, 2.0]],
  ['side',  [3.40, 1.20, 2.1], [0.0, 0.95, 2.0]],
  ['front', [0.10, 1.30, -1.4], [0.0, 0.95, 2.0]],
];
for (const [name, eye, target] of views) {
  await page.evaluate(([e, t]) => {
    for (let i = 0; i < 4; i++) window.__scene.renderFree(e, t, 40, 1 / 30);
  }, [eye, target]);
  const d = await page.evaluate(() => document.getElementById('gl').toDataURL('image/png'));
  writeFileSync(`${OUT}/char-${name}.png`, Buffer.from(d.split(',')[1], 'base64'));
  console.log('  ', name);
}
await browser.close();
