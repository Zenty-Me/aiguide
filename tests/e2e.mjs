// Browser checks with playwright-core. No browser download: uses installed Chrome/Edge.
// Under WSL there is no Linux browser, so the script re-runs itself with Windows node.
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), '..');
const distDir = join(root, 'dist');
const shotsDir = join(root, '.work/screenshots');

const toWindowsPath = (value) =>
  value.replace(/^\/mnt\/([a-z])\//, (_, drive) => `${drive.toUpperCase()}:\\`).replace(/\//g, '\\');

if (process.platform === 'linux' && existsSync('/mnt/c') && process.env.ZENTY_E2E_RELAY !== '1') {
  const windowsNode = ['/mnt/c/nvm4w/nodejs/node.exe', '/mnt/c/Program Files/nodejs/node.exe'].find(
    existsSync,
  );
  if (!windowsNode) {
    console.error('No Windows node found; cannot run a browser under WSL.');
    process.exit(1);
  }
  console.log(`relaying to Windows node: ${windowsNode}`);
  const result = spawnSync(windowsNode, [toWindowsPath(scriptPath)], {
    stdio: 'inherit',
    cwd: toWindowsPath(root),
    env: { ...process.env, ZENTY_E2E_RELAY: '1' },
  });
  process.exit(result.status ?? 1);
}

const { chromium } = await import('playwright-core');
const { startServer } = await import('./serve.mjs');

const PORT = Number(process.env.E2E_PORT ?? 4331);
const BASE = `http://127.0.0.1:${PORT}`;

const BROWSERS =
  process.platform === 'win32'
    ? [
        process.env.CHROME_PATH,
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : [
        process.env.CHROME_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
      ];

const executablePath = BROWSERS.find((candidate) => candidate && existsSync(candidate));
if (!executablePath) {
  console.error('No Chrome/Edge binary found. Set CHROME_PATH to run browser tests.');
  process.exit(1);
}

mkdirSync(shotsDir, { recursive: true });

let failures = 0;
let checks = 0;
function check(condition, message, detail = '') {
  checks += 1;
  if (!condition) {
    failures += 1;
    console.error(`FAIL  ${message}${detail ? `\n      ${detail}` : ''}`);
  }
}

const server = await startServer(distDir, PORT);
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });

const DELIBERATE_404 = `${BASE}/does-not-exist/`;
// Exact, deliberate artifacts of this suite; anything else counts as an error.
const tolerated = [
  {
    url: `${BASE}/search-index.json`,
    text: /^Failed to load resource: net::ERR_FAILED$/,
    reason: 'search failure test aborts the index request',
  },
];
const pageErrors = [];
context.on('page', (page) => {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    pageErrors.push({
      kind: 'console',
      text: msg.text(),
      url: msg.location()?.url ?? page.url(),
    });
  });
  page.on('pageerror', (error) =>
    pageErrors.push({ kind: 'pageerror', text: error.message, url: page.url() }),
  );
});

const page = await context.newPage();

// --- homepage + theme --------------------------------------------------------
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
check((await page.title()).includes('Zenty AI Guide'), 'home: title');
check((await page.locator('h1').count()) === 1, 'home: exactly one h1');
check((await page.locator('.path-list a').count()) >= 4, 'home: route list should contain lesson links');
await page.screenshot({ path: join(shotsDir, 'home-desktop.png'), fullPage: true });

const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme);
await page.click('[data-theme-toggle]');
const themeAfter = await page.evaluate(() => document.documentElement.dataset.theme);
check(themeBefore !== themeAfter, 'theme: toggle should change data-theme');
check(
  (await page.evaluate(() => localStorage.getItem('zenty-theme'))) === themeAfter,
  'theme: preference not persisted',
);
await page.reload({ waitUntil: 'networkidle' });
check(
  (await page.evaluate(() => document.documentElement.dataset.theme)) === themeAfter,
  'theme: reload should keep the chosen theme',
);
await page.screenshot({ path: join(shotsDir, 'home-dark.png'), fullPage: false });
await page.click('[data-theme-toggle]');
await page.reload({ waitUntil: 'networkidle' });
check(
  (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light',
  'theme: switching back to light should persist',
);

// --- keyboard shortcut must not steal focus from the input -------------------
await page.goto(`${BASE}/search/`, { waitUntil: 'networkidle' });
await page.click('[data-search-input]');
await page.keyboard.type('a/b');
check(
  (await page.inputValue('[data-search-input]')) === 'a/b',
  'shortcut: "/" inside the search field must insert text, not move focus',
);
await page.keyboard.press('Escape');
await page.fill('[data-search-input]', '');
await page.click('h1');
await page.keyboard.press('/');
check(
  await page.evaluate(() => document.activeElement?.hasAttribute('data-search-input') ?? false),
  'shortcut: "/" should focus the search field',
);

// --- search: Chinese substring, English case-insensitivity, AND terms --------
const waitForIndex = () =>
  page.waitForFunction(
    () => !/正在载入/.test(document.querySelector('[data-search-status]')?.textContent ?? '正在载入'),
    { timeout: 10000 },
  );
// Debounced input means the DOM settles a moment after fill(); read after it.
const countResults = async () => {
  await page.waitForTimeout(300);
  return page.locator('[data-search-results] li').count();
};

await waitForIndex();
await page.fill('[data-search-input]', 'MCP');
const mcpUpper = await countResults();
await page.fill('[data-search-input]', 'mcp');
const mcpLower = await countResults();
check(mcpUpper > 0, 'search: "MCP" should match articles');
check(mcpUpper === mcpLower, 'search: English terms should be case-insensitive');

const firstTitle = await page.locator('[data-search-results] li a').first().textContent();
check(Boolean(firstTitle && firstTitle.trim().length > 3), 'search: results should render titles');

await page.fill('[data-search-input]', 'MCP 权限');
const andCount = await countResults();
check(andCount > 0 && andCount <= mcpUpper, 'search: AND terms should narrow results');
const snippetText = await page.locator('[data-search-results] li').first().innerText();
check(
  snippetText.includes('权限') || snippetText.includes('MCP'),
  'search: snippet should show a matched term',
);
await page.screenshot({ path: join(shotsDir, 'search-results.png'), fullPage: true });

await page.fill('[data-search-input]', '');
const mcpChip = page.locator('label.chip').filter({ has: page.locator('input[value="mcp"]') });
await mcpChip.click();
check(
  await page.evaluate(() => document.querySelector('input[value="mcp"]')?.checked ?? false),
  'search: clicking the chip should check the category',
);
const mcpOnly = await countResults();
check(
  mcpOnly > 0 && mcpOnly < mcpUpper,
  `search: category filter should narrow to MCP articles (${mcpOnly} of ${mcpUpper})`,
);
await mcpChip.click();

await page.fill('[data-search-input]', 'zzzz-no-match');
await page.waitForSelector('[data-search-empty]:not([hidden])', { timeout: 5000 }).catch(() => null);
check(await page.isVisible('[data-search-empty]'), 'search: empty state should appear for no matches');

await page.goto(`${BASE}/search/?q=%E6%9D%83%E9%99%90`, { waitUntil: 'networkidle' });
await waitForIndex();
const permCount = await countResults();
check(permCount > 0, 'search: query string should pre-fill and search');

await page.goto(`${BASE}/search/?q=Windows`, { waitUntil: 'networkidle' });
await waitForIndex();
const windowsCount = await countResults();
const windowsHrefs = await page
  .locator('[data-search-results] li a')
  .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
check(windowsCount > 0, 'search: "Windows" should match the setup article');
check(
  windowsHrefs.includes('/articles/codex-windows-setup/'),
  'search: "Windows" should surface codex-windows-setup',
);

await page.goto(`${BASE}/search/?q=${encodeURIComponent('幂等')}`, { waitUntil: 'networkidle' });
await waitForIndex();
const idempotencyCount = await countResults();
const idempotencyHrefs = await page
  .locator('[data-search-results] li a')
  .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
check(idempotencyCount > 0, 'search: 幂等 should match article text');
check(
  idempotencyHrefs.includes('/articles/automation-idempotency/'),
  'search: 幂等 should surface automation-idempotency',
);

await page.goto(`${BASE}/search/`, { waitUntil: 'networkidle' });
await waitForIndex();
await page.waitForTimeout(300);
check(await page.isVisible('[data-search-hint]'), 'search: hint should show with an empty query');

// --- search: index load failure, keyboard retry, recovery -------------------
await page.route('**/search-index.json', (route) => route.abort());
await page.goto(`${BASE}/search/`, { waitUntil: 'networkidle' });
check(await page.isVisible('[data-search-failure]'), 'search: failure panel should show when the index fails');
check(
  !(await page.isVisible('[data-search-hint]')),
  'search: hint should stay hidden while the index failed',
);
await page.evaluate(() => document.querySelector('[data-search-input]')?.focus());
let retryFocused = false;
for (let i = 0; i < 30 && !retryFocused; i += 1) {
  await page.keyboard.press('Tab');
  retryFocused = await page.evaluate(
    () => document.activeElement?.hasAttribute('data-search-retry') ?? false,
  );
}
check(retryFocused, 'search: retry button should be reachable with the keyboard');
await page.unroute('**/search-index.json');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-search-results] li', { timeout: 10000 }).catch(() => null);
check(
  (await page.locator('[data-search-results] li').count()) > 0,
  'search: keyboard retry should recover once the index loads',
);
check(
  !(await page.isVisible('[data-search-failure]')),
  'search: failure panel should hide after a successful retry',
);

// --- search: start guides are indexed and filterable ------------------------
await page.goto(`${BASE}/search/?q=${encodeURIComponent('代充')}`, { waitUntil: 'networkidle' });
await waitForIndex();
const chargingHrefs = await page
  .locator('[data-search-results] li a')
  .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
check(chargingHrefs.length > 0, 'search: 代充 should match start guides');
check(
  chargingHrefs.some((href) => href?.startsWith('/start/')),
  'search: 代充 should surface a /start/ guide',
  chargingHrefs.join(', '),
);

await page.goto(`${BASE}/search/`, { waitUntil: 'networkidle' });
await waitForIndex();
await page.fill('[data-search-input]', '凭据');
const credentialAll = await countResults();
const startChip = page.locator('label.chip').filter({ has: page.locator('input[value="start"]') });
check((await startChip.count()) === 1, 'search: missing 起步指南 filter chip');
await startChip.click();
const credentialStart = await countResults();
const startOnlyHrefs = await page
  .locator('[data-search-results] li a')
  .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
check(
  credentialStart > 0 && credentialStart <= credentialAll,
  `search: start chip should narrow 凭据 results (${credentialStart} of ${credentialAll})`,
);
check(
  startOnlyHrefs.length > 0 && startOnlyHrefs.every((href) => href?.startsWith('/start/')),
  'search: start chip should only return /start/ guides',
  startOnlyHrefs.join(', '),
);
const guideMeta = await page.locator('[data-search-results] li').first().innerText();
check(guideMeta.includes('起步指南'), 'search: guide results should show a 起步指南 label');
await startChip.click();

// --- article: TOC, copy, progress -------------------------------------------
await page.goto(`${BASE}/articles/codex-first-task/`, { waitUntil: 'networkidle' });
check((await page.locator('.toc-wrap a').count()) > 1, 'article: desktop TOC links missing');
const tocHref = await page.locator('.toc-wrap a').nth(1).getAttribute('href');
await page.click(`.toc-wrap a[href="${tocHref}"]`);
check(
  decodeURIComponent(await page.evaluate(() => location.hash)) === tocHref,
  'article: TOC link should update the hash',
);
check((await page.locator(tocHref).count()) === 1, 'article: TOC target heading should exist');

const copyButton = page.locator('.copy-btn').first();
check((await copyButton.count()) === 1, 'article: copy button missing');
await copyButton.click();
await page.waitForFunction(
  () => document.querySelector('.copy-btn')?.textContent?.includes('已复制'),
  null,
  { timeout: 3000 },
);
check(
  (await copyButton.textContent())?.includes('已复制'),
  'article: copy button should confirm success',
);
const clipboard = await page.evaluate(() => navigator.clipboard.readText());
check(clipboard.trim().length > 0, 'article: clipboard should contain code');

await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(200);
const progressWidth = await page.evaluate(
  () => (document.querySelector('[data-progress-bar]')?.style.width ?? '0%'),
);
check(progressWidth !== '0%', 'article: reading progress should advance on scroll');
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: join(shotsDir, 'article-desktop.png'), fullPage: false });

// --- tool: static-first cost calculator ------------------------------------
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${BASE}/tools/cost-calculator/`, { waitUntil: 'networkidle' });
check((await page.locator('h1').count()) === 1, 'tool: exactly one h1');
check((await page.title()).includes('成本计算器'), 'tool: title should name the calculator');
const toolHtml = await page.content();
check(!toolHtml.includes('astro-island'), 'tool: must not hydrate an island');
check(toolHtml.includes('<noscript'), 'tool: missing noscript fallback');
check(
  (await page.locator('table.compare-table tbody tr').count()) >= 6,
  'tool: reference table should list the mainstream plans',
);
const defaultUsd = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
check(/^\$\d/.test(defaultUsd), `tool: default estimate should render (${defaultUsd})`);
await page.fill('[data-calc-requests]', '300');
const raisedUsd = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
check(
  raisedUsd !== defaultUsd,
  `tool: raising daily requests should change the estimate (${defaultUsd} → ${raisedUsd})`,
);
const raisedTokens = ((await page.locator('[data-calc-tokens-in]').textContent()) ?? '').replace(/[^\d]/g, '');
check(
  raisedTokens === '39600000',
  `tool: monthly input tokens should be 39,600,000 (got ${raisedTokens})`,
);
const tierVerdict = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-verdict]').textContent()) ?? '').trim();
check(/API|订阅/.test(tierVerdict), 'tool: break-even verdict should render');
await page.selectOption('[data-calc-preset]', 'light');
const presetUsd = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
check(
  presetUsd !== raisedUsd,
  `tool: preset should reprice the estimate (${raisedUsd} → ${presetUsd})`,
);

// Edge cases: a zero-request month still has a well-defined per-request cost,
// absurd magnitudes must explain themselves instead of printing Infinity, and
// a cleared exchange rate must drop the CNY amount rather than show ¥0.
await page.selectOption('[data-calc-preset]', 'daily');
await page.fill('[data-calc-days]', '22');
await page.fill('[data-calc-input]', '6000');
await page.fill('[data-calc-output]', '1500');
await page.fill('[data-calc-requests]', '0');
const zeroUsd = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
check(zeroUsd === '$0.00', `tool: zero requests should cost $0.00 (got ${zeroUsd})`);
const zeroBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(zeroBreak.includes('889'), `tool: $20 break-even should stay 889 requests at zero usage (got ${zeroBreak})`);
await page.fill('[data-calc-requests]', '1e308');
const overflowError = page.locator('[data-calc-error]');
check(await overflowError.isVisible(), 'tool: absurd usage should show a validation message');
check(
  ((await overflowError.textContent()) ?? '').trim().length > 0 &&
    !(await page.content()).includes('Infinity'),
  'tool: validation message must replace Infinity in the output',
);
await page.fill('[data-calc-requests]', '30');
await page.fill('[data-calc-fx]', '');
const cnyless = ((await page.locator('[data-calc-cny]').textContent()) ?? '').trim();
check(
  cnyless.includes('汇率') && !cnyless.includes('¥0'),
  `tool: clearing the rate should explain the missing CNY value (got ${cnyless})`,
);
const usdAfterFx = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
check(/^\$\d/.test(usdAfterFx), `tool: USD estimate should survive a missing rate (got ${usdAfterFx})`);
await page.fill('[data-calc-fx]', '7.2');
await page.fill('[data-calc-input]', '1e9');
check(
  await overflowError.isVisible(),
  'tool: token counts above the cap should show a validation message',
);
await page.fill('[data-calc-input]', '6000');
check(!(await overflowError.isVisible()), 'tool: valid input should clear the validation message');

// Validation boundaries and the exact break-even case.
await page.fill('[data-calc-days]', '32');
check(await overflowError.isVisible(), 'tool: 32 days should be rejected');
check(((await page.locator('[data-calc-usd]').textContent()) ?? '').trim() === '—', 'tool: invalid days should clear the estimate');
await page.fill('[data-calc-days]', '22');
await page.fill('[data-calc-requests]', '-5');
check(await overflowError.isVisible(), 'tool: negative requests should be rejected');
await page.fill('[data-calc-requests]', '30');
await page.fill('[data-calc-fx]', '-1');
const negativeFxCny = ((await page.locator('[data-calc-cny]').textContent()) ?? '').trim();
check(
  negativeFxCny.includes('汇率') && /^\$\d/.test(((await page.locator('[data-calc-usd]').textContent()) ?? '').trim()),
  `tool: a negative rate should keep USD and hide CNY (got ${negativeFxCny})`,
);
await page.fill('[data-calc-fx]', '7.2');
await page.fill('[data-calc-price-in]', '0');
await page.fill('[data-calc-price-out]', '0');
const freeBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(freeBreak.includes('无有限盈亏平衡次数'), `tool: zero prices should report no finite break-even (got ${freeBreak})`);

// Exactly $20.00: 100 in / 100 out at $0.04 / $1.96 per 1M, 20 × 5000 = 100,000 calls.
await page.fill('[data-calc-days]', '20');
await page.fill('[data-calc-requests]', '5000');
await page.fill('[data-calc-input]', '100');
await page.fill('[data-calc-output]', '100');
await page.fill('[data-calc-price-in]', '0.04');
await page.fill('[data-calc-price-out]', '1.96');
const exactUsd = ((await page.locator('[data-calc-usd]').textContent()) ?? '').trim();
const exactTier = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-verdict]').textContent()) ?? '').trim();
const exactHint = ((await page.locator('[data-calc-hint]').textContent()) ?? '').trim();
const exactBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(exactUsd === '$20.00', `tool: exact case should bill $20.00 (got ${exactUsd})`);
check(exactTier.includes('基本持平'), `tool: exact case tier card should read 持平 (got ${exactTier})`);
check(!exactTier.includes('省'), `tool: exact case tier card must not claim savings (got ${exactTier})`);
check(exactHint.includes('基本持平'), `tool: exact case hint should agree with the tier card (got ${exactHint})`);
check(!exactHint.includes('已高于'), `tool: exact case hint must not say 已高于 (got ${exactHint})`);
check(
  exactBreak.includes('100,000') && !exactBreak.includes('100,001'),
  `tool: exact break-even should be 100,000 requests (got ${exactBreak})`,
);

// Large exact quotients: 1 in + 11 out at $0.01 / $0.09 per 1M is $0.000001 per
// call, so $20 is exactly 20,000,000 calls. Float division drifts past 1e-9 here.
await page.fill('[data-calc-input]', '1');
await page.fill('[data-calc-output]', '11');
await page.fill('[data-calc-price-in]', '0.01');
await page.fill('[data-calc-price-out]', '0.09');
const largeExactBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(
  largeExactBreak.includes('20,000,000') && !largeExactBreak.includes('20,000,001'),
  `tool: $20 break-even should be exactly 20,000,000 requests (got ${largeExactBreak})`,
);

// Just below an integral quotient: 0.01 + 11 × $0.089999 = $0.999989 per 1M
// tokens, so 20 / (0.999989 / 1e6) rounds up to 20,000,221.
await page.fill('[data-calc-price-out]', '0.089999');
const roundedUpBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(
  roundedUpBreak.includes('20,000,221'),
  `tool: a non-integral break-even should round up (got ${roundedUpBreak})`,
);

// Extreme scales: a 17-digit break-even keeps its last digit, and a positive cost
// too small for a float to show is reported as overflow, never as "$0".
await page.fill('[data-calc-days]', '22');
await page.fill('[data-calc-requests]', '30');
await page.fill('[data-calc-input]', '1');
await page.fill('[data-calc-output]', '0');
await page.fill('[data-calc-price-in]', '3e-10');
await page.fill('[data-calc-price-out]', '0');
const digitBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(
  digitBreak.includes('66,666,666,666,666,667'),
  `tool: a 17-digit break-even must keep its last digit (got ${digitBreak})`,
);
await page.fill('[data-calc-price-in]', '1e-306');
const subnormalBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(
  subnormalBreak.includes('超出可展示范围') && !subnormalBreak.includes('当前单次费用为 $0'),
  `tool: a $1e-306 token price must not be reported as zero cost (got ${subnormalBreak})`,
);
await page.fill('[data-calc-input]', '1e-250');
await page.fill('[data-calc-output]', '1');
await page.fill('[data-calc-price-in]', '1e-250');
await page.fill('[data-calc-price-out]', '1e-306');
const underflowBreak = ((await page.locator('[data-calc-tier="20"] [data-calc-tier-break]').textContent()) ?? '').trim();
check(
  underflowBreak.includes('超出可展示范围') && !underflowBreak.includes('Infinity'),
  `tool: an underflowing float product must fall back to the exact quotient (got ${underflowBreak})`,
);

// Back to defaults before the screenshot.
await page.selectOption('[data-calc-preset]', 'daily');
await page.fill('[data-calc-days]', '22');
await page.fill('[data-calc-requests]', '30');
await page.fill('[data-calc-input]', '6000');
await page.fill('[data-calc-output]', '1500');
await page.fill('[data-calc-fx]', '7.2');
await page.screenshot({ path: join(shotsDir, 'tool-cost-calculator.png'), fullPage: true });
const toolOverflow1280 = await page.evaluate(
  () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
);
check(toolOverflow1280 <= 1, `tool 1280px: horizontal overflow ${toolOverflow1280}px`);
await page.goto(`${BASE}/start/chatgpt-plus-vs-pro/`, { waitUntil: 'networkidle' });
const startOverflow1280 = await page.evaluate(
  () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
);
check(startOverflow1280 <= 1, `start guide 1280px: horizontal overflow ${startOverflow1280}px`);

// --- mobile: nav + overflow at 390 and 320 ----------------------------------
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 780 });
  for (const path of ['/', '/start/', '/start/account-types/', '/start/chatgpt-plus-vs-pro/', '/tools/cost-calculator/', '/paths/', '/categories/', '/categories/mcp/', '/articles/', '/articles/mcp-boundaries/', '/articles/codex-windows-setup/', '/articles/automation-idempotency/', '/search/', '/about/', '/changelog/', '/404.html']) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(overflow <= 1, `mobile ${width}px ${path}: horizontal overflow ${overflow}px`);
  }

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const toggle = page.locator('[data-nav-toggle]');
  const box = await toggle.boundingBox();
  check(Boolean(box && box.height >= 44 && box.width >= 44), `mobile ${width}px: nav toggle below 44px`);
  check(!(await page.isVisible('[data-nav-panel]')), `mobile ${width}px: nav should start closed`);
  await toggle.click();
  check(await page.isVisible('[data-nav-panel]'), `mobile ${width}px: nav should open`);
  await page.screenshot({ path: join(shotsDir, `home-mobile-${width}-nav.png`), fullPage: false });
  await page.keyboard.press('Escape');
  check(!(await page.isVisible('[data-nav-panel]')), `mobile ${width}px: Escape should close nav`);

  if (width === 390) {
    await page.goto(`${BASE}/articles/agent-tool-loop/`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: join(shotsDir, 'article-mobile-390.png'), fullPage: true });
  }
}

// --- visual regressions: tonal edge, start CTA, mobile comparison table ------
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
const tonalContrast = await page.evaluate(async () => {
  const button = document.querySelector('.btn--tonal');
  if (!button) return null;
  const parse = (value) => value.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = () => {
    const style = getComputedStyle(button);
    const a = luminance(parse(style.borderTopColor));
    const b = luminance(parse(style.backgroundColor));
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
  };
  const light = ratio();
  document.documentElement.dataset.theme = 'dark';
  // The background colour transitions, so let it settle before reading it.
  await new Promise((resolve) => setTimeout(resolve, 250));
  const dark = ratio();
  delete document.documentElement.dataset.theme;
  return { light, dark };
});
check(
  Boolean(tonalContrast && tonalContrast.light >= 3.2 && tonalContrast.dark >= 3.2),
  `a11y: tonal button border should contrast 3:1 in both themes (${JSON.stringify(tonalContrast)})`,
);

await page.setViewportSize({ width: 390, height: 780 });
await page.goto(`${BASE}/start/`, { waitUntil: 'networkidle' });
const startMobile = await page.evaluate(() => {
  const lineCount = (element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size;
  };
  const headers = Array.from(document.querySelectorAll('.table-wrap thead th'));
  const cta = document.querySelector('.start-item-cta');
  return {
    headerLines: headers.map(lineCount),
    headerWhiteSpace: headers.map((cell) => getComputedStyle(cell).whiteSpace),
    ctaDisplay: cta ? getComputedStyle(cta).display : '',
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});
check(
  startMobile.headerLines.length === 4 && startMobile.headerLines.every((lines) => lines === 1),
  `start 390px: comparison headers should stay on one line (${startMobile.headerLines.join(',')})`,
);
check(
  startMobile.headerWhiteSpace.every((value) => value === 'nowrap'),
  `start 390px: comparison headers must be nowrap (${startMobile.headerWhiteSpace.join(',')})`,
);
check(
  startMobile.ctaDisplay === 'inline-flex',
  `start: tutorial CTA should stay inline-flex (${startMobile.ctaDisplay})`,
);
check(startMobile.overflow <= 1, `start 390px: horizontal overflow ${startMobile.overflow}px`);

// --- regressions: nav focus containment, dual TOC highlight, copy toolbar ----
await page.setViewportSize({ width: 390, height: 780 });
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.locator('[data-nav-toggle]').click();
check(
  (await page.evaluate(() => document.querySelector('main')?.inert === true)),
  'a11y: page content should be inert while the mobile nav is open',
);
const panelStops = await page.evaluate(() => {
  const panel = document.querySelector('[data-nav-panel]');
  const toggle = document.querySelector('[data-nav-toggle]');
  return [toggle, ...(panel ? Array.from(panel.querySelectorAll('a[href], button')) : [])].filter(
    (element) => element && element.offsetParent !== null,
  ).length;
});
for (let step = 0; step <= panelStops; step += 1) await page.keyboard.press('Tab');
check(
  await page.evaluate(() => {
    const active = document.activeElement;
    const panel = document.querySelector('[data-nav-panel]');
    return Boolean(active && panel && panel.contains(active));
  }),
  'a11y: Tab must stay inside the open mobile nav',
);
await page.keyboard.press('Escape');
check(
  await page.evaluate(() => document.activeElement?.hasAttribute('data-nav-toggle') ?? false),
  'a11y: closing the nav should return focus to the toggle',
);
check(
  (await page.evaluate(() => document.querySelector('main')?.inert === false)),
  'a11y: page content should be interactive again after closing the nav',
);

// Focus must not be sent to a control the desktop layout has hidden.
await page.setViewportSize({ width: 390, height: 780 });
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.locator('[data-nav-toggle]').click();
await page.evaluate(() => document.querySelector('[data-nav-panel] a')?.focus());
await page.setViewportSize({ width: 1024, height: 900 });
await page.waitForTimeout(120);
const focusAfterBreakpoint = await page.evaluate(() => {
  const active = document.activeElement;
  const toggle = document.querySelector('[data-nav-toggle]');
  const panel = document.querySelector('[data-nav-panel]');
  return {
    visible: Boolean(active && active.offsetParent !== null),
    inPanel: Boolean(active && panel && panel.contains(active)),
    isToggle: active === toggle,
    panelHidden: Boolean(panel && panel.hidden),
    inert: document.querySelector('main')?.inert === true,
    label: (active?.textContent ?? '').trim().slice(0, 12),
  };
});
check(focusAfterBreakpoint.panelHidden, 'a11y: crossing to desktop should close the mobile nav');
check(!focusAfterBreakpoint.inert, 'a11y: crossing to desktop should release inert content');
check(
  focusAfterBreakpoint.visible && !focusAfterBreakpoint.inPanel && !focusAfterBreakpoint.isToggle,
  `a11y: focus after the 768px breakpoint should sit on a visible desktop control (${focusAfterBreakpoint.label})`,
);

// The footer is dark in both themes, so its focus ring needs its own colour.
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
const footerRing = await page.evaluate(() => {
  const footer = document.querySelector('.site-footer');
  const link = footer?.querySelector('a');
  if (!footer || !link) return null;
  link.focus();
  const style = getComputedStyle(link);
  const parse = (value) => value.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = lum(parse(style.outlineColor));
  const b = lum(parse(getComputedStyle(footer).backgroundColor));
  return {
    width: Number.parseFloat(style.outlineWidth),
    style: style.outlineStyle,
    ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100,
  };
});
check(
  Boolean(footerRing && footerRing.width >= 2 && footerRing.style !== 'none' && footerRing.ratio >= 3),
  `a11y: footer focus ring should contrast with the dark footer (${JSON.stringify(footerRing)})`,
);

// Touch rows inside the article keep a 44px minimum.
await page.setViewportSize({ width: 390, height: 780 });
await page.goto(`${BASE}/articles/codex-first-task/`, { waitUntil: 'networkidle' });
const mobileRows = await page.evaluate(() => {
  const heights = (selector) =>
    Array.from(document.querySelectorAll(selector)).map((el) => Math.round(el.getBoundingClientRect().height));
  return { toc: heights('.toc-mobile a'), copy: heights('.copy-btn') };
});
check(
  mobileRows.toc.length > 0 && mobileRows.toc.every((h) => h >= 44),
  `article 390px: toc rows under 44px (${mobileRows.toc.join(',')})`,
);
check(
  mobileRows.copy.length > 0 && mobileRows.copy.every((h) => h >= 44),
  `article 390px: copy button under 44px (${mobileRows.copy.join(',')})`,
);

await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${BASE}/articles/codex-first-task/`, { waitUntil: 'networkidle' });
const tocHeading = await page.locator('.toc-wrap a').nth(1).getAttribute('href');
await page.click(`.toc-wrap a[href="${tocHeading}"]`);
const highlightedCopies = await page.evaluate(
  (href) =>
    Array.from(document.querySelectorAll(`.toc a[href="${href}"]`)).filter(
      (link) => link.getAttribute('aria-current') === 'location',
    ).length,
  tocHeading,
);
check(
  highlightedCopies >= 2,
  `toc: desktop and mobile copies should highlight together (${highlightedCopies})`,
);

await page.setViewportSize({ width: 390, height: 780 });
await page.goto(`${BASE}/articles/mcp-first-server/`, { waitUntil: 'networkidle' });
const coveredBlocks = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.code-block')).filter((block) => {
    const button = block.querySelector('.copy-btn');
    const pre = block.querySelector('pre');
    if (!button || !pre) return false;
    return button.getBoundingClientRect().bottom > pre.getBoundingClientRect().top + 1;
  }).length,
);
check(coveredBlocks === 0, `article 390px: copy button covers the first code line (${coveredBlocks})`);

// --- 404 + reduced motion ----------------------------------------------------
await page.setViewportSize({ width: 1280, height: 900 });
const notFound = await page.goto(`${BASE}/does-not-exist/`);
check(notFound?.status() === 404, '404: unknown route should return 404 status');
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
const reduced = await page.evaluate(() => {
  const link = document.querySelector('.path-list a');
  return link ? getComputedStyle(link).transitionDuration : 'none';
});
const reducedSeconds = Number.parseFloat(reduced);
check(
  reduced === 'none' || (Number.isFinite(reducedSeconds) && reducedSeconds <= 0.001),
  `motion: reduced-motion should disable transitions (${reduced})`,
);

// Only the deliberate navigation to an unknown route may fail. Anything else,
// including any other 404, is a real error.
const isDeliberateNotFound = (entry) =>
  entry.kind === 'console' &&
  entry.url === DELIBERATE_404 &&
  /^Failed to load resource: the server responded with a status of 404/.test(entry.text);
const isTolerated = (entry) =>
  entry.kind === 'console' &&
  tolerated.some((item) => item.url === entry.url && item.text.test(entry.text));
const realErrors = pageErrors.filter((entry) => !isDeliberateNotFound(entry) && !isTolerated(entry));
check(
  realErrors.length === 0,
  'browser: console/page errors',
  realErrors.map((entry) => `${entry.kind} ${entry.url}: ${entry.text}`).join('\n      '),
);
const ignoredCount = pageErrors.length - realErrors.length;
if (ignoredCount > 0) console.log(`ignored ${ignoredCount} deliberate error(s): deliberate 404 navigation + aborted index request`);

await browser.close();
server.close();

console.log(`\n${checks - failures}/${checks} browser checks passed`);
if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('e2e: OK');
