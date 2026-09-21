// Resolve Playwright whether it is installed locally or globally.
// ESM ignores NODE_PATH, so global installs must be imported by absolute path.
const CANDIDATES = [
  'playwright',
  '/opt/node22/lib/node_modules/playwright/index.js',
  '/usr/lib/node_modules/playwright/index.js',
  '/usr/local/lib/node_modules/playwright/index.js',
];
export async function loadPlaywright() {
  const errors = [];
  for (const c of CANDIDATES) {
    try {
      const m = await import(c);
      // a global CJS install surfaces everything under .default
      const pw = m.chromium ? m : (m.default?.chromium ? m.default : null);
      if (pw) return pw;
      errors.push(`${c}: loaded but exposes no chromium`);
    } catch (e) { errors.push(`${c}: ${e.message}`); }
  }
  throw new Error('Playwright not found. Tried:\n  ' + errors.join('\n  ') +
    '\nInstall with: npm i -D playwright');
}
/** Chromium that ships with this environment; falls back to Playwright's own. */
export const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
].filter(Boolean);

export async function launch(pw, extra = {}) {
  const { existsSync } = await import('fs');
  const executablePath = CHROME_PATHS.find(p => existsSync(p));
  return pw.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: [
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--no-sandbox', '--disable-dev-shm-usage', '--disable-lcd-text',
      '--force-device-scale-factor=1',
    ],
    ...extra,
  });
}
