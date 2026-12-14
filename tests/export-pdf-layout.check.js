/**
 * 回归：「导出 PDF」直接下载 —— 2026-12-15
 *
 * 用户诉求：
 *   「我希望当前的 导出 pdf 自动弹出下载 pdf 而不是这样保存（打印面板），排版布局目前不要改动」
 *
 * 实现口径（本项目）：
 *   点「导出 PDF」→ 选项框（附带答案 / 附带解析）→ 点「下载 PDF」→ 浏览器直接落盘一个 .pdf 文件，
 *   不再新开窗口、不再弹打印面板。排版仍是原 buildPdfDoc() / PDF_CSS 的 A4 讲义
 *   （封面只写分区名 + 共 N 题 + 日期；连续题号；双栏选项；✅ 正确答案；💡 解析；.sol 蓝条）。
 *   渲染：父文档里零尺寸裁剪容器（Shadow DOM 隔离 PDF_CSS）按 182mm（687.87px）内容宽排好 → dompdf.js（WASM，纯前端）→ Blob → <a download>。
 *
 * 断言：
 *   ① 控制栏按钮文案为「导出 PDF」，旧「打印」按钮已不存在；
 *   ② 点按钮先弹选项框（此时无下载、无新窗口）；确认后触发的是**下载事件**而非 popup；
 *   ③ 文件名 = 分区名_N题.pdf，内容以 %PDF 开头、A4 页面、非空；
 *   ④ PDF 可提取文本：题数 === 当前筛选结果题数，编号连续「第 1 题 … 第 N 题」；
 *   ⑤ 页首只有分区名一个标题 + 「共 N 题 · 日期」，正文不含筛选条件/App 界面字样；
 *   ⑥ 每题都有 ABCD 选项、✅ 正确答案、💡 解析；
 *   ⑦ 复盘态导出：题数 === 复盘池题数，且带「我的作答」行；
 *   ⑧ 全程无 JS 报错、无新窗口。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-layout.check.js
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
const TMP = path.join(os.tmpdir(), 'export-pdf-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 生产环境跑在同源静态托管上（./vendor、./fonts 同源可取）；测试用本地静态服务器复现同源路径。 */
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

function pdfText(file) {
  return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
}
function pdfInfo(file) {
  const out = execFileSync('pdfinfo', ['-enc', 'UTF-8', file]).toString('utf8');
  const pages = Number((out.match(/^Pages:\s+(\d+)/m) || [])[1] || 0);
  const sizeLine = (out.match(/^Page size:\s+(.+)$/m) || [])[1] || '';
  const title = (out.match(/^Title:\s+(.+)$/m) || [])[1] || '';
  return { pages, sizeLine, title };
}

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 24) pool.push(q); });
  });
  const withSol = pool.filter(q => q.solution && String(q.solution).trim().length > 10);
  if (withSol.length < 12) return null;
  const out = withSol.slice(0, 16).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_导出PDF16题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_导出PDF16题', questionCount: out.length, questions: out }));
  return file;
}

const pdfBtn = p => p.locator('#controls button', { hasText: '导出 PDF' }).first();

/* [2026-12-15] 两段式不变：先弹选项框，点「下载 PDF」后**下载事件**落盘（不再有新窗口）。 */
async function downloadPdfViaOptions(page, opts) {
  await (await pdfBtn(page)).click();
  await page.waitForSelector('#pdfOptGo', { timeout: 8000 });
  if (opts && opts.withAnswer === false) await page.uncheck('#pdfWithAns');
  if (opts && opts.withSolution === false) await page.uncheck('#pdfWithSol');
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 180000 }),
    page.click('#pdfOptGo')
  ]);
  const tmp = path.join(TMP, 'dl-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.pdf');
  await dl.saveAs(tmp);
  return { path: tmp, name: dl.suggestedFilename() };
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或有解析题目不足：' + SRC); process.exit(2); }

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
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 16) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // ① 按钮文案
  const btns = await p.evaluate(() => [...document.querySelectorAll('#controls button')].map(x => x.textContent.trim()));
  check('① 控制栏有「导出 PDF」按钮', btns.some(t => t.indexOf('导出 PDF') >= 0), JSON.stringify(btns));
  check('① 旧「打印」按钮已移除', !btns.some(t => t === '打印'), JSON.stringify(btns));

  // ② 先做一次筛选：搜索关键词（走真实搜索框）
  await p.fill('#searchBox', '正确');
  await sleep(1200);
  let filtered = await p.evaluate(() => filteredQuestions.length);
  if (filtered === 0 || filtered === 16) {
    await p.fill('#searchBox', '');
    await sleep(1000);
    filtered = await p.evaluate(() => filteredQuestions.length);
  }
  console.log('  当前筛选结果:', filtered, '题');

  // ② 点按钮 → 选项框阶段：无下载、无新窗口
  let earlyDl = 0;
  const onEarlyDl = () => { earlyDl++; };
  p.on('download', onEarlyDl);
  await (await pdfBtn(p)).click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  await sleep(600);
  check('② 选项框阶段没有触发下载/新窗口', earlyDl === 0 && popupSeen === 0, 'dl=' + earlyDl + ' popup=' + popupSeen);
  // 继续走真实流程（选项框已开着）
  const [dl1] = await Promise.all([
    p.waitForEvent('download', { timeout: 180000 }),
    p.click('#pdfOptGo')
  ]);
  p.off('download', onEarlyDl);
  const pdf1 = path.join(TMP, 'dl-main.pdf');
  await dl1.saveAs(pdf1);
  const fname1 = dl1.suggestedFilename();

  // ③ 文件本身
  const buf = fs.readFileSync(pdf1);
  const zoneLabel = await p.evaluate(() => zoneName(activeZone));
  check('③ 触发的是下载而不是新窗口', popupSeen === 0, 'popup=' + popupSeen);
  check('③ 文件名 = 分区名_N题.pdf', fname1 === zoneLabel + '_' + filtered + '题.pdf', fname1);
  check('③ 文件以 %PDF 开头且非空', buf.slice(0, 5).toString('latin1') === '%PDF-' && buf.length > 5000, buf.slice(0, 8).toString('latin1') + ' / ' + buf.length + ' B');
  const info = pdfInfo(pdf1);
  check('③ A4 页面且页数 > 0', /595\.\d+\s*x\s*841\.\d+/.test(info.sizeLine) && info.pages > 0, info.pages + ' 页 / ' + info.sizeLine);
  check('③ 文档标题为「分区名 · N 题」', info.title === zoneLabel + ' · ' + filtered + ' 题', info.title);

  // ④⑤⑥ 文本层（矢量文本，可搜索可复制）
  const txt = pdfText(pdf1);
  const norm = txt.replace(/\s+/g, '');
  const count = (re) => (txt.match(re) || []).length;
  const noMatches = [];
  for (let i = 1; i <= filtered; i++) if (norm.indexOf('第' + i + '题') < 0) noMatches.push(i);
  const optMarks = count(/(^|\s)[A-D][.．]/gm);
  // 解析正文里常出现「故正确答案为B」之类句子 ⇒ 答案行只认带冒号的「正确答案：」
  const ansLines = count(/正确答案[：:]/g);
  console.log('  PDF:', JSON.stringify({ pages: info.pages, chars: txt.length, ansLines, sol: count(/💡/g), optMarks, missingNo: noMatches.slice(0, 5) }));

  check('④ PDF 文本里题号连续齐全（第 1 … 第 N 题）', noMatches.length === 0, noMatches.slice(0, 8).join(','));
  check('④ 未多排题（不含第 N+1 题）', norm.indexOf('第' + (filtered + 1) + '题') < 0);
  check('⑤ 页首标题写分区名', norm.indexOf(zoneLabel) >= 0, zoneLabel);
  check('⑤ meta 为「共 N 题 · 日期」', norm.indexOf('共' + filtered + '题') >= 0 && /\d{4}-\d{2}-\d{2}/.test(txt));
  check('⑤ 页尾有「— 共 N 题 —」', norm.indexOf('—共' + filtered + '题—') >= 0);
  check('⑤ 正文不含筛选/复盘描述词', !/筛选|复盘|题目与解析|生成于/.test(txt));
  check('⑤ 不含 App 界面元素字样', !/导出筛选|导出备份|导出PDF|重置进度|做题统计|自动解析：/.test(txt));
  check('⑥ 每题都有「✅ 正确答案」', count(/✅/g) === filtered && ansLines === filtered, count(/✅/g) + ' / ' + ansLines + ' vs ' + filtered);
  check('⑥ 每题都有「💡 解析」', count(/💡/g) === filtered, count(/💡/g) + '/' + filtered);
  check('⑥ 选项标记数量 ≥ 4N（双栏 ABCD）', optMarks >= filtered * 4, optMarks + ' vs ' + filtered * 4);
  // 留存样例，供人工翻看
  const sample = path.join(ROOT, 'docs', '20261215-导出PDF直接下载-筛选' + filtered + '题.pdf');
  try { fs.copyFileSync(pdf1, sample); } catch (e) {}

  // ⑦ 复盘态导出
  await p.fill('#searchBox', '');
  await sleep(900);
  await p.evaluate(() => {
    const cards = [...document.querySelectorAll('#content .question')].slice(0, 2);
    cards.forEach(c => { const o = c.querySelector('.q-options .option'); if (o) o.click(); });
  });
  await sleep(800);
  await p.evaluate(() => startReview());
  await sleep(900);
  await p.evaluate(() => {
    const card = document.querySelector('#content .question');
    const opt = card && card.querySelector('.q-options .option');
    if (opt) opt.click();     // 复盘里答一题，才有「我的作答」行
  });
  await sleep(700);
  const pool = await p.evaluate(() => reviewSession.keys.length);
  const dl2 = await downloadPdfViaOptions(p);
  const txt2 = pdfText(dl2.path);
  const mine = (txt2.match(/我的作答/g) || []).length;
  const ans2 = (txt2.match(/正确答案[：:]/g) || []).length;
  console.log('  复盘 PDF:', JSON.stringify({ name: dl2.name, mine, ans: ans2 }));
  check('⑦ 复盘导出文件名 = 分区名_N题.pdf', dl2.name === zoneLabel + '_' + pool + '题.pdf', dl2.name);
  check('⑦ 复盘导出题数 = 复盘池题数', ans2 === pool, ans2 + ' vs ' + pool);
  check('⑦ 复盘页首同样只写分区名（无「复盘」字样）', txt2.replace(/\s+/g, '').indexOf(zoneLabel) >= 0 && txt2.indexOf('复盘') < 0);
  check('⑦ 已作答的题带「我的作答」行', mine >= 1, mine);

  check('⑨ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('⑨ 全程没有打开新窗口', popupSeen === 0, popupSeen);

  await b.close();
  srv.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
