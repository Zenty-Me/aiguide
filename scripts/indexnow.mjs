// IndexNow submitter. Zero dependencies: reads the built sitemap and posts the
// URL list. IndexNow only *accepts* a submission; it does not mean indexed.
//
//   node scripts/indexnow.mjs --key <KEY> [--dry-run]
//
// The key must match public/<KEY>.txt, which the live site serves so IndexNow
// can verify ownership before accepting URLs.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const TIMEOUT_MS = 15000;
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;
const USAGE = '用法：node scripts/indexnow.mjs --key <KEY> [--dry-run]';

const fail = (message) => {
  console.error(`indexnow: ${message}`);
  process.exit(1);
};

let key = '';
let dryRun = false;
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--dry-run') dryRun = true;
  else if (arg === '--key') key = args[index + 1] ?? '';
  else if (!arg.startsWith('--key=')) fail(`未知参数 ${arg}；${USAGE}`);
  else key = arg.slice('--key='.length);
  if (arg === '--key') index += 1;
}
if (!KEY_PATTERN.test(key)) fail(`--key 必须是 8–128 位字母、数字或短横线；${USAGE}`);

const site = JSON.parse(await readFile(join(root, 'src/data/site.json'), 'utf8'));
const origin = new URL(site.url).origin;
const host = new URL(site.url).host;

const locations = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => match[1]);

async function readSitemapUrls() {
  const index = join(dist, 'sitemap-index.xml');
  const fallback = join(dist, 'sitemap-0.xml');
  if (!existsSync(index)) {
    if (!existsSync(fallback)) fail(`缺少 ${fallback}，请先运行 npm run build`);
    return locations(await readFile(fallback, 'utf8'));
  }
  const urls = [];
  for (const child of locations(await readFile(index, 'utf8'))) {
    const url = new URL(child);
    const file = resolve(dist, `.${url.pathname}`);
    if (
      url.origin !== origin ||
      !file.startsWith(dist + sep) ||
      !file.toLowerCase().endsWith('.xml')
    ) {
      fail(`sitemap-index.xml 含有不属于本站或超出 dist/ 的子 sitemap：${child}`);
    }
    urls.push(...locations(await readFile(file, 'utf8')));
  }
  return urls;
}

const seen = new Set();
const targets = [];
for (const loc of await readSitemapUrls()) {
  let url;
  try {
    url = new URL(loc);
  } catch {
    fail(`sitemap 中的 URL 无法解析：${loc}`);
  }
  if (url.origin !== origin || seen.has(loc)) continue;
  seen.add(loc);
  targets.push(loc);
}
if (targets.length === 0) fail('sitemap 中没有可提交的站内 URL');

const keyFile = join(root, 'public', `${key}.txt`);
if (!existsSync(keyFile)) fail(`缺少公钥文件 public/${key}.txt`);
const keyText = (await readFile(keyFile, 'utf8')).trim();
if (keyText !== key) fail(`public/${key}.txt 的内容必须正好是 ${key}`);

if (dryRun) {
  console.log(`dry run：${targets.length} 个 URL，未发送任何请求`);
  for (const loc of targets) console.log(loc);
  process.exit(0);
}

async function request(url, init = {}) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    return fail(`请求 ${url} 失败：${error.message}`);
  }
}

const keyLocation = `${origin}/${key}.txt`;
const verification = await request(keyLocation);
const verificationText = (await verification.text()).trim();
if (verification.status !== 200 || verificationText !== key) {
  fail(`公钥校验失败：${keyLocation} 返回 HTTP ${verification.status}，内容应为 ${key}`);
}

const response = await request('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key, keyLocation, urlList: targets }),
});
if (response.status !== 200 && response.status !== 202) {
  const body = (await response.text()).slice(0, 500);
  fail(`IndexNow 返回 HTTP ${response.status}：${body}`);
}
console.log(`IndexNow 已接收 ${targets.length} 个 URL（HTTP ${response.status}）。接收不等于收录。`);