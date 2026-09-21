// Exercises the playable paths end to end: movement, wall/pier collision,
// camera collision, mode and framing toggles, and quality switching.
import { loadPlaywright, launch } from './playwright-loader.mjs';

const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto('http://127.0.0.1:8099/index.html?quality=low&hud=0',
  { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__scene && window.__scene.ready, { timeout: 420000 });
await page.evaluate(() => window.__scene.setCaptureSize(320, 180));

const check = (name, pass, detail = '') =>
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);

// --- 1. the figure walks (via the key path, camera-relative) ---
let r = await page.evaluate(async () => {
  window.__scene.placeCharacter(0, 6.0, Math.PI);
  const a = window.__scene.debugCharacter().root.slice();
  document.getElementById('gl').dispatchEvent(new Event('click'));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
  for (let i = 0; i < 90; i++) window.__scene.step(1 / 30);
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
  return { from: a, to: window.__scene.debugCharacter().root.slice() };
});
const moved = Math.hypot(r.to[0] - r.from[0], r.to[2] - r.from[2]);
check('W key moves the figure', moved > 1.0, `travelled ${moved.toFixed(2)} m`);

// --- 2. cannot walk through the outer wall (aisle is clear of piers at z = 3) ---
r = await page.evaluate(() => {
  window.__scene.placeCharacter(6.2, 3.0, 0);
  return window.__scene.walk(1, 0, 260);     // straight at the +X wall
});
check('outer wall blocks the figure', r[0] < 7.9 && r[0] > 6.5,
  `stopped at x=${r[0].toFixed(2)} (wall inner face 7.40, figure radius 0.34 -> expect ~7.06)`);

// --- 3. cannot walk through a pier ---
r = await page.evaluate(() => {
  window.__scene.placeCharacter(3.5, 4.0, 0);
  return window.__scene.walk(0, -1, 200);    // straight at the pier at (3.5, 0)
});
const pierDist = Math.hypot(r[0] - 3.5, r[2] - 0);
check('pier blocks the figure', pierDist > 1.4 && pierDist < 1.8,
  `stopped ${pierDist.toFixed(2)} m from the pier centre (radius 1.19 + figure 0.34 = 1.53)`);

// --- 4. the figure never sinks below the floor ---
r = await page.evaluate(() => {
  window.__scene.placeCharacter(0, 4, Math.PI);
  let minY = 9;
  for (let i = 0; i < 180; i++) {
    window.__scene.step(1 / 30);
    const d = window.__scene.debugCharacter();
    minY = Math.min(minY, d.ankleL[1], d.ankleR[1], d.skirtHemY);
  }
  return minY;
});
check('no ground penetration', r >= -0.002, `lowest point y=${r.toFixed(4)}`);

// --- 5. framing toggle changes the aspect ratio ---
r = await page.evaluate(() => {
  const out = {};
  window.__scene.setCaptureSize(null, null);   // release the pinned capture size
  window.__scene.setFraming('wide');    out.wide = window.__scene.stats();
  window.__scene.setFraming('vertical'); out.vert = window.__scene.stats();
  window.__scene.setFraming('wide');
  window.__scene.setCaptureSize(320, 180);
  return out;
});
check('vertical / widescreen framing', r.wide.width > r.wide.height && r.vert.height > r.vert.width,
  `wide ${r.wide.width}x${r.wide.height}, vertical ${r.vert.width}x${r.vert.height}`);

// --- 6. quality presets apply ---
r = await page.evaluate(() => {
  const out = [];
  for (const q of ['low', 'medium', 'high', 'ultra']) {
    window.__scene.setQuality(q);
    const s = window.__scene.stats();
    out.push({ q, w: s.width, h: s.height });
  }
  window.__scene.setQuality('low');
  return out;
});
check('quality presets change render scale', r[0].w < r[3].w,
  r.map(x => `${x.q}:${x.w}x${x.h}`).join(' '));

// --- 7. the cinematic is deterministic and the right length ---
r = await page.evaluate(() => {
  const dur = window.__scene.cinematicDuration;
  window.__scene.placeCharacter(0, 7.6, Math.PI);
  window.__scene.renderCinematicFrame(0, 1 / 24);
  const a = window.__scene.debugCharacter().root.slice();
  window.__scene.renderCinematicFrame(6.5, 1 / 24);
  const mid = window.__scene.debugCharacter().root.slice();
  window.__scene.renderCinematicFrame(dur, 1 / 24);
  const end = window.__scene.debugCharacter().root.slice();
  return { dur, a, mid, end };
});
check('cinematic is 10-15 s', r.dur >= 10 && r.dur <= 15, `${r.dur}s`);
check('cinematic moves the figure down the passage', r.a[2] > r.mid[2] && r.mid[2] > r.end[2],
  `z ${r.a[2].toFixed(1)} -> ${r.mid[2].toFixed(1)} -> ${r.end[2].toFixed(1)}`);

// --- 8. HUD hides for clean capture ---
r = await page.evaluate(() => {
  window.__scene.setHud(false);
  const hidden = document.getElementById('hud').classList.contains('hidden');
  window.__scene.setHud(true);
  const shown = !document.getElementById('hud').classList.contains('hidden');
  window.__scene.setHud(false);
  return hidden && shown;
});
check('HUD toggles for clean capture', r);

// --- 9. debug overlay is a separate toggle ---
r = await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3' }));
  const on = document.getElementById('perf').classList.contains('on');
  const hudStillHidden = document.getElementById('hud').classList.contains('hidden');
  return on && hudStillHidden;
});
check('performance overlay is independent of the HUD', r);

console.log(errors.length ? `\nconsole errors:\n  ${errors.join('\n  ')}` : '\nno console errors');
await browser.close();
