// Headless capture: stills and a cinematic frame sequence.
//
// Rendering here runs on SwiftShader (no GPU in this environment), so frames
// are produced offline at a FIXED timestep rather than in real time. The result
// is deterministic and correctly paced regardless of how slow each frame was.
import { writeFileSync, mkdirSync, existsSync, rmSync } from 'fs';
import { loadPlaywright, launch } from './playwright-loader.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
};
const BASE = arg('url', 'http://127.0.0.1:8099/index.html');
const OUT = arg('out', './capture');
const MODE = arg('mode', 'stills');            // stills | cinematic
const QUALITY = arg('quality', 'medium');
const FRAMING = arg('framing', 'wide');
const W = parseInt(arg('width', FRAMING === 'vertical' ? '540' : '960'), 10);
const H = parseInt(arg('height', FRAMING === 'vertical' ? '960' : '540'), 10);
const FPS = parseInt(arg('fps', '24'), 10);
const DURATION = parseFloat(arg('duration', '0'));

mkdirSync(OUT, { recursive: true });

const pw = await loadPlaywright();
const browser = await launch(pw);
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));

await page.goto(`${BASE}?quality=${QUALITY}&hud=0&framing=${FRAMING}`,
  { waitUntil: 'domcontentloaded', timeout: 60000 });
console.log('loading scene...');
await page.waitForFunction(() => window.__scene && window.__scene.ready, { timeout: 420000 });
await page.evaluate(([w, h, f]) => {
  window.__scene.setHud(false);
  window.__scene.setFraming(f);
  window.__scene.setCaptureSize(w, h);
}, [W, H, FRAMING]);
console.log(`ready — capturing at ${W}x${H}, quality=${QUALITY}, framing=${FRAMING}`);

const grab = async (file) => {
  const dataUrl = await page.evaluate(() => document.getElementById('gl').toDataURL('image/png'));
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
};

if (MODE === 'stills') {
  // settle cloth + particles before the first frame
  await page.evaluate(() => { for (let i = 0; i < 24; i++) window.__scene.step(1 / 30, 3.2); });

  const shots = [
    { name: '01-passage',  t: 3.4 },
    { name: '02-approach', t: 6.2 },
    { name: '03-deep',     t: 9.0 },
    { name: '04-far',      t: 11.6 },
  ];
  for (const s of shots) {
    await page.evaluate((tt) => {
      for (let i = 0; i < 6; i++) window.__scene.renderCinematicFrame(tt, 1 / 30);
    }, s.t);
    await grab(`${OUT}/${s.name}.png`);
    console.log('  still', s.name);
  }
  // a free look at the guardian statue, to show the sculpted asset up close
  await page.evaluate(() => {
    for (let i = 0; i < 6; i++) {
      window.__scene.renderFree([1.05, 2.15, -0.4], [3.45, 1.95, -3.0], 44, 1 / 30);
    }
  });
  await grab(`${OUT}/05-guardian.png`);
  console.log('  still 05-guardian');

  const stats = await page.evaluate(() => window.__scene.stats());
  writeFileSync(`${OUT}/stats.json`, JSON.stringify(stats, null, 2));
} else {
  const dur = DURATION || await page.evaluate(() => window.__scene.cinematicDuration);
  const total = Math.round(dur * FPS);
  const frameDir = `${OUT}/frames`;
  if (existsSync(frameDir)) rmSync(frameDir, { recursive: true });
  mkdirSync(frameDir, { recursive: true });
  console.log(`cinematic: ${dur}s @ ${FPS}fps = ${total} frames`);

  // warm the sim so cloth and embers are settled on frame 0
  await page.evaluate((fps) => {
    for (let i = 0; i < 40; i++) window.__scene.renderCinematicFrame(0, 1 / fps);
  }, FPS);

  const t0 = Date.now();
  for (let i = 0; i < total; i++) {
    const t = i / FPS;
    await page.evaluate(([tt, fps]) => window.__scene.renderCinematicFrame(tt, 1 / fps), [t, FPS]);
    await grab(`${frameDir}/f${String(i).padStart(4, '0')}.png`);
    if (i % 12 === 0 || i === total - 1) {
      const el = (Date.now() - t0) / 1000;
      const eta = el / (i + 1) * (total - i - 1);
      console.log(`  frame ${i + 1}/${total}  ${(el / (i + 1)).toFixed(2)}s/frame  eta ${(eta / 60).toFixed(1)}min`);
    }
  }
  console.log('frames written to', frameDir);
}

await browser.close();
console.log('done ->', OUT);
