// Loads the scene in headless Chromium and reports whether it actually runs.
import { loadPlaywright, launch } from './playwright-loader.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:8099/index.html?quality=medium';
const OUT = process.argv[3] || '/tmp/smoke.png';

const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

let ready = false;
try {
  await page.waitForFunction(() => window.__scene && window.__scene.ready, { timeout: 300000 });
  ready = true;
} catch (e) {
  logs.push('[timeout] window.__scene never became ready');
}

if (ready) {
  const stats = await page.evaluate(() => window.__scene.stats());
  console.log('STATS', JSON.stringify(stats, null, 1));
  // let a few frames run
  await page.waitForTimeout(3000);
} else {
  const errText = await page.evaluate(() => document.getElementById('err')?.textContent || '');
  const statText = await page.evaluate(() => document.getElementById('stat')?.textContent || '');
  console.log('LOADER STATE:', statText);
  if (errText) console.log('PAGE ERROR:\n' + errText);
}
await page.screenshot({ path: OUT });
console.log('--- console ---');
console.log(logs.slice(0, 40).join('\n') || '(none)');
await browser.close();
console.log('ready:', ready, '| screenshot:', OUT);
