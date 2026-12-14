/**
 * 回归：导出 PDF 分段生成 + 合并 —— 2026-12-15b
 *
 * 背景（iOS Safari 实测事故）：
 *   用户点「下载 PDF」整页崩成 "A problem repeatedly occurred"。根因是 dompdf 快照太大把 iPhone 的
 *   WebContent 进程撑爆（12 题快照 52MB：字体按 5 个家族名重复 5 份 ≈ 32MB + 配图被跨域 canvas
 *   污染按原始 RGB 塞进快照 ≈ 20MB，且不分段）。
 *   修法：字体统一到 400/700 两份小字库（题库∪GB2312 子集）、配图 useCORS 走 JPEG、按题数分段生成
 *   （桌面 20 题/段，触屏 10 题/段）再用 pdf-lib 合并。版式仍用同一套 buildPdfDoc()/PDF_CSS。
 *
 * 断言（桌面视口 → 25 题 = 20 + 5 两段）：
 *   ① 真实点击导出 → 下载事件拿到 .pdf，无新窗口、无 JS 报错；
 *   ② 确实走了分段：buildPdfWithDompdf 被调用 2 次，PDFLib 被加载；
 *   ③ 合并结果是一份合法 PDF：%PDF 开头、A4、页数 > 0、标题 = 分区名 · N 题；
 *   ④ 文本连续完整：第 1…25 题齐全且无第 26 题；每题 ✅ 正确答案 + 💡 解析 + ≥4 个选项；
 *   ⑤ 页首标题与 meta 只出现一次（只有第一段有页首），页尾「— 共 25 题 —」只出现一次（只有末段有页尾）；
 *   ⑥ 段边界处题目（第 20 / 21 题）顺序正确、不丢不重。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-chunk.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'export-pdf-chunk-test');
const N = 25;

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer(root) {
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.ttf': 'font/ttf',
    '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(String(req.url || '/').split('?')[0]);
    if (p === '/') p = '/index.html';
    const fp = path.normalize(path.join(root, p));
    if (!fp.startsWith(root) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(fp)] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/index.html' })));
}

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const cand = src.questions.filter(q => q.solution && String(q.solution).trim().length > 10 &&
    ['判断推理', '言语理解与表达', '常识判断', '数量关系'].includes(q.bigCategory));
  if (cand.length < N) return null;
  const out = cand.slice(0, N).map((q, i) => Object.assign(JSON.parse(JSON.stringify(q)), { source: '分段回归 第' + (i + 1) + '题' }));
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, 'fixture_' + N + '.json');
  fs.writeFileSync(file, JSON.stringify({ name: '分段回归' + N + '题', questionCount: out.length, questions: out }));
  return file;
}

function pdfText(file) {
  return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 128 * 1024 * 1024 }).toString('utf8');
}
function pdfInfo(file) {
  const out = execFileSync('pdfinfo', ['-enc', 'UTF-8', file]).toString('utf8');
  const pages = Number((out.match(/^Pages:\s+(\d+)/m) || [])[1] || 0);
  const sizeLine = (out.match(/^Page size:\s+(.+)$/m) || [])[1] || '';
  const title = (out.match(/^Title:\s+(.+)$/m) || [])[1] || '';
  return { pages, sizeLine, title };
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }
  const { srv, url } = await startServer(ROOT);
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1024, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  let popupSeen = 0;
  p.on('pageerror', e => errs.push(e.message));
  p.on('popup', () => { popupSeen++; });
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(url, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 80; i++) {
    await sleep(300);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= N) break;
  }
  await p.evaluate(() => switchZone('gk'));
  for (let i = 0; i < 80; i++) {
    await sleep(300);
    const ready = await p.evaluate(() => filteredQuestions.length >= 1 && (filteredQuestions[0].content || '').length > 10 && (filteredQuestions[0].solution || '').length > 10);
    if (ready) break;
  }
  // 计数：走真实 UI 时 buildPdfWithDompdf 的调用次数（验证分段真的发生）
  await p.evaluate(() => {
    window.__dompdfCalls = [];
    const orig = window.buildPdfWithDompdf;
    window.buildPdfWithDompdf = async function (html, meta) {
      const r = await orig.call(this, html, meta);
      window.__dompdfCalls.push({ len: html.length, size: r.size, meta: meta || null });
      return r;
    };
  });

  const t0 = Date.now();
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [dl] = await Promise.all([
    p.waitForEvent('download', { timeout: 300000 }),
    p.click('#pdfOptGo')
  ]);
  const out = path.join(TMP, 'chunk-' + N + '.pdf');
  await dl.saveAs(out);
  const ms = Date.now() - t0;

  // ① 下载与文件
  const buf = fs.readFileSync(out);
  check('① 触发下载而非新窗口', popupSeen === 0, 'popup=' + popupSeen);
  check('① 文件名 = 分区名_N题.pdf', dl.suggestedFilename() === '国考与省考_' + N + '题.pdf', dl.suggestedFilename());
  check('① 文件以 %PDF 开头且非空', buf.slice(0, 5).toString('latin1') === '%PDF-' && buf.length > 5000, buf.slice(0, 8).toString('latin1') + ' / ' + buf.length + ' B');

  // ② 分段证据
  const calls = await p.evaluate(() => window.__dompdfCalls || []);
  const libLoaded = await p.evaluate(() => typeof window.PDFLib === 'object' && !!window.PDFLib && typeof window.PDFLib.PDFDocument === 'function');
  check('② 25 题被切成 2 段（桌面 20 题/段）', calls.length === 2, JSON.stringify(calls.map(c => c.len + '/' + c.size)));
  check('② 合并库 pdf-lib 已加载', libLoaded);
  console.log('  耗时 ' + ms + ' ms，' + JSON.stringify({ bytes: buf.length }));

  // ③ PDF 元信息
  const info = pdfInfo(out);
  check('③ A4 页面且页数 > 0', /595\.\d+\s*x\s*841\.\d+/.test(info.sizeLine) && info.pages > 0, info.pages + ' 页 / ' + info.sizeLine);
  check('③ 文档标题为「分区名 · N 题」', info.title === '国考与省考 · ' + N + ' 题', info.title);

  // ④⑤⑥ 文本层
  const txt = pdfText(out);
  const norm = txt.replace(/\s+/g, '');
  const count = (re) => (txt.match(re) || []).length;
  const missing = [];
  for (let i = 1; i <= N; i++) if (norm.indexOf('第' + i + '题') < 0) missing.push(i);
  const optMarks = count(/(^|\s)[A-D][.．]/gm);
  const ansLines = count(/正确答案[：:]/g);
  const sols = count(/💡/g);
  const titleHits = (norm.match(/国考与省考/g) || []).length;
  const endHits = (norm.match(/—共25题—/g) || []).length;
  console.log('  PDF:', JSON.stringify({ pages: info.pages, chars: txt.length, ansLines, sols, optMarks, missing: missing.slice(0, 5), titleHits, endHits }));

  check('④ 题号 1…25 连续齐全', missing.length === 0, missing.slice(0, 8).join(','));
  check('④ 未多排题（不含第 26 题）', norm.indexOf('第' + (N + 1) + '题') < 0);
  check('④ 解析正文没有截断丢失：每题都有 💡 解析', sols === N, sols + '/' + N);
  check('④ 每题都有 ✅ 正确答案', count(/✅/g) === N && ansLines === N, count(/✅/g) + ' / ' + ansLines + ' vs ' + N);
  check('④ 选项标记数量 ≥ 4N', optMarks >= N * 4, optMarks + ' vs ' + N * 4);
  check('⑤ 页首标题只出现一次（非首段无重复页首）', titleHits === 1, titleHits);
  check('⑤ 「共 25 题」meta/页尾各一次、无「共 20 题/5 题」的分段残留', norm.indexOf('共20题') < 0 && norm.indexOf('共5题') < 0 && endHits === 1, 'endHits=' + endHits);
  check('⑤ 页尾「— 共 25 题 —」只出现一次（仅末段）', endHits === 1, endHits);
  const p20 = norm.indexOf('第20题'), p21 = norm.indexOf('第21题');
  check('⑥ 段边界第 20 → 21 题顺序正确且都存在', p20 >= 0 && p21 > p20, p20 + ' / ' + p21);
  check('⑥ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  // 留存样例（供人工翻看）
  try {
    fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
    fs.copyFileSync(out, path.join(ROOT, 'docs', '20261215-导出PDF分段合并-25题.pdf'));
  } catch (e) {}

  await b.close();
  srv.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
