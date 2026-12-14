/**
 * 回归：导出 PDF 的「带答案 / 带解析」选项（直接下载版）—— 2026-12-15
 *
 * 用户诉求（延续 2026-12-09e）：
 *   「导出 PDF 可以带解析 / 不带解析、带答案 / 不带答案」；2026-12-15 起改为点「下载 PDF」直接落盘。
 *
 * 实现口径：
 *   点「导出 PDF」先弹选项框，两个独立勾选框（附带答案 / 附带解析），默认都勾；
 *   · 取消「附带答案」⇒ 不排「我的作答」与「✅ 正确答案」；
 *   · 取消「附带解析」⇒ 不排「💡 解析」；
 *   两者互不影响，都取消就是纯题目册；确认后浏览器**下载** .pdf，不再开新窗口。
 *
 * 断言：
 *   ① 点按钮先出现选项框（此时未下载、未开新窗口）；
 *   ② 选项框默认「附带答案」「附带解析」都勾选，且写明题数；
 *   ③ 点「取消」不产生下载，弹窗消失；
 *   ④ 默认（都勾）→ 每题有答案、有解析；
 *   ⑤ 只取消解析 → 有答案、无解析；
 *   ⑥ 只取消答案 → 无答案、无「我的作答」、有解析；
 *   ⑦ 两者都取消 → 无答案、无解析，题数不变（纯题目册）；
 *   ⑧ 文件名后缀：_无答案 / _无解析 / _无答案_无解析；
 *   ⑨ 全程无 JS 报错、无新窗口。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-options.check.js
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
const TMP = path.join(os.tmpdir(), 'export-pdf-options-test');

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
const pdfText = file => execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');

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
  const out = withSol.slice(0, 12).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_导出PDF选项12题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_导出PDF选项12题', questionCount: out.length, questions: out }));
  return file;
}

const pdfBtn = p => p.locator('#controls button', { hasText: '导出 PDF' }).first();

/* 从 PDF 文本层数数：题数（「第 N 题」的反推）、答案行（带冒号的「正确答案：」）、解析块（💡）、我的作答 */
function pdfCounts(file) {
  const t = pdfText(file);
  const ans = (t.match(/正确答案[：:]/g) || []).length;
  const sol = (t.match(/💡/g) || []).length;
  const mine = (t.match(/我的作答/g) || []).length;
  let q = 0;
  const norm = t.replace(/\s+/g, '');
  for (let i = 1; i <= 999; i++) { if (norm.indexOf('第' + i + '题') >= 0) q = i; else break; }
  return { q, ans, sol, mine };
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或有解析题目不足：' + SRC); process.exit(2); }

  const { srv, url } = await startServer(ROOT);
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1024, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  let popupSeen = 0, dlSeen = 0;
  p.on('pageerror', e => errs.push(e.message));
  p.on('popup', () => { popupSeen++; });
  p.on('download', () => { dlSeen++; });
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(url, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 12) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // ① 选项框出现（此时还不应有任何下载 / 新窗口）
  await (await pdfBtn(p)).click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  check('① 点「导出 PDF」先弹出选项框', await p.isVisible('#pdfOptGo'));
  await sleep(600);
  check('① 选项框阶段还没有开始下载', dlSeen === 0, dlSeen);
  check('① 选项框阶段还没有打开新窗口', popupSeen === 0, popupSeen);

  // ② 默认勾选与题数
  const dlg = await p.evaluate(() => ({
    text: document.querySelector('#pdfOptGo') ? document.querySelector('#pdfOptGo').closest('.inline-confirm-box').textContent : '',
    ans: document.querySelector('#pdfWithAns').checked,
    sol: document.querySelector('#pdfWithSol').checked
  }));
  const total = await p.evaluate(() => filteredQuestions.length);
  check('② 默认「附带答案」勾选', dlg.ans === true, dlg.ans);
  check('② 默认「附带解析」勾选', dlg.sol === true, dlg.sol);
  check('② 弹窗写明题数（共 ' + total + ' 题）', dlg.text.indexOf('共 ' + total + ' 题') >= 0, dlg.text.slice(0, 60));

  // ③ 取消不产生下载
  await p.click('#pdfOptCancel');
  await sleep(700);
  check('③ 点「取消」关闭弹窗', !(await p.$('#pdfOptGo')));
  check('③ 点「取消」不产生下载/新窗口', dlSeen === 0 && popupSeen === 0, 'dl=' + dlSeen + ' popup=' + popupSeen);

  async function openWith(withAns, withSol) {
    await (await pdfBtn(p)).click();
    await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
    if (!withAns) await p.uncheck('#pdfWithAns');
    if (!withSol) await p.uncheck('#pdfWithSol');
    const [dl] = await Promise.all([
      p.waitForEvent('download', { timeout: 180000 }),
      p.click('#pdfOptGo')
    ]);
    const tmp = path.join(TMP, 'opt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.pdf');
    await dl.saveAs(tmp);
    return { path: tmp, name: dl.suggestedFilename() };
  }
  const zoneLabel = await p.evaluate(() => zoneName(activeZone));

  // ④ 默认：答案 + 解析都在
  let f = await openWith(true, true);
  let c = pdfCounts(f.path);
  console.log('  默认导出:', JSON.stringify(c), f.name);
  check('④ 默认导出：题数 = 筛选数', c.q === total, c.q + ' vs ' + total);
  check('④ 默认导出：每题都有正确答案', c.ans === c.q && c.q > 0, c.ans + '/' + c.q);
  check('④ 默认导出：每题都有解析', c.sol === c.q, c.sol + '/' + c.q);
  check('⑧ 默认文件名无后缀', f.name === zoneLabel + '_' + total + '题.pdf', f.name);

  // ⑤ 只取消解析
  f = await openWith(true, false);
  c = pdfCounts(f.path);
  console.log('  无解析:', JSON.stringify(c), f.name);
  check('⑤ 取消解析：仍每题有正确答案', c.ans === c.q && c.q > 0, c.ans + '/' + c.q);
  check('⑤ 取消解析：一个解析块都没有', c.sol === 0, c.sol);
  check('⑧ 无解析文件名带 _无解析', f.name === zoneLabel + '_' + total + '题_无解析.pdf', f.name);

  // ⑥ 只取消答案
  f = await openWith(false, true);
  c = pdfCounts(f.path);
  console.log('  无答案:', JSON.stringify(c), f.name);
  check('⑥ 取消答案：一个答案行都没有', c.ans === 0, c.ans);
  check('⑥ 取消答案：也没有「我的作答」行', c.mine === 0, c.mine);
  check('⑥ 取消答案：解析照旧每题都有', c.sol === c.q && c.q > 0, c.sol + '/' + c.q);
  check('⑧ 无答案文件名带 _无答案', f.name === zoneLabel + '_' + total + '题_无答案.pdf', f.name);

  // ⑦ 两者都取消 = 纯题目册
  f = await openWith(false, false);
  c = pdfCounts(f.path);
  console.log('  纯题目册:', JSON.stringify(c), f.name);
  check('⑦ 都取消：无答案无解析，仍保留全部题目', c.q === total && c.ans === 0 && c.sol === 0, JSON.stringify(c));
  check('⑧ 都取消文件名带 _无答案_无解析', f.name === zoneLabel + '_' + total + '题_无答案_无解析.pdf', f.name);

  check('⑨ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('⑨ 全程没有打开新窗口', popupSeen === 0, popupSeen);
  // 4 次导出 + 前面确认取消：下载次数应为 4
  check('⑨ 每次确认恰好下载 1 个文件（共 4 次）', dlSeen === 4, dlSeen);

  await b.close();
  srv.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
