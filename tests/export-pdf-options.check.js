/**
 * 回归：导出 PDF 的「带答案 / 带解析」选项 —— 2026-12-09e
 *
 * 用户诉求原文（节选）：「那个导出 PDF 可以增加一个，就是带解析和不带解析，带答案和不带答案的
 *   这种 PDF……顶部不要显示说什么筛选的什么什么题这种的文字性的描述」。
 *
 * 实现口径：
 *   点「导出 PDF」先弹选项框，两个独立勾选框（附带答案 / 附带解析），默认都勾；
 *   · 取消「附带答案」⇒ 不排「我的作答」与「✅ 正确答案」；
 *   · 取消「附带解析」⇒ 不排「💡 解析」；
 *   两者互不影响，都取消就是纯题目册。
 *
 * 断言：
 *   ① 点按钮先出现选项框（未生成 PDF、未开新窗口）；
 *   ② 选项框默认「附带答案」「附带解析」都勾选，且写明题数；
 *   ③ 点「取消」不产生新窗口，弹窗消失；
 *   ④ 默认（都勾）→ 每题有答案、有解析；
 *   ⑤ 只取消解析 → 有答案、无解析；
 *   ⑥ 只取消答案 → 无答案、无「我的作答」、有解析；
 *   ⑦ 两者都取消 → 无答案、无解析，题数不变（纯题目册）；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-options.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'export-pdf-options-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

const docCounts = popup => popup.evaluate(() => ({
  q: document.querySelectorAll('.q').length,
  ans: document.querySelectorAll('.ans').length,
  sol: document.querySelectorAll('.sol').length,
  mine: document.querySelectorAll('.mine').length
}));

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或有解析题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1024, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 12) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // ① 选项框出现（此时还不应有 popup）
  let popupSeen = 0;
  p.on('popup', () => { popupSeen++; });
  await (await pdfBtn(p)).click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  check('① 点「导出 PDF」先弹出选项框', await p.isVisible('#pdfOptGo'));
  await sleep(600);
  check('① 选项框阶段还没有打开排版页', popupSeen === 0, popupSeen);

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

  // ③ 取消不产生新窗口
  await p.click('#pdfOptCancel');
  await sleep(700);
  check('③ 点「取消」关闭弹窗', !(await p.$('#pdfOptGo')));
  check('③ 点「取消」不打开排版页', popupSeen === 0, popupSeen);

  async function openWith(withAns, withSol) {
    await (await pdfBtn(p)).click();
    await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
    if (!withAns) await p.uncheck('#pdfWithAns');
    if (!withSol) await p.uncheck('#pdfWithSol');
    const [popup] = await Promise.all([
      p.waitForEvent('popup', { timeout: 25000 }),
      p.click('#pdfOptGo')
    ]);
    await popup.waitForSelector('.doc', { timeout: 20000 }); // [PDF 2026-12-15] 窗口在点击时先预开、内容异步写入
    await sleep(1100);
    return popup;
  }

  // ④ 默认：答案 + 解析都在
  let popup = await openWith(true, true);
  let c = await docCounts(popup);
  console.log('  默认导出:', JSON.stringify(c));
  check('④ 默认导出：题数 = 筛选数', c.q === total, c.q + ' vs ' + total);
  check('④ 默认导出：每题都有正确答案', c.ans === c.q && c.q > 0, c.ans + '/' + c.q);
  check('④ 默认导出：每题都有解析', c.sol === c.q, c.sol + '/' + c.q);
  await popup.close();

  // ⑤ 只取消解析
  popup = await openWith(true, false);
  c = await docCounts(popup);
  console.log('  无解析:', JSON.stringify(c));
  check('⑤ 取消解析：仍每题有正确答案', c.ans === c.q && c.q > 0, c.ans + '/' + c.q);
  check('⑤ 取消解析：一个解析块都没有', c.sol === 0, c.sol);
  await popup.close();

  // ⑥ 只取消答案
  popup = await openWith(false, true);
  c = await docCounts(popup);
  console.log('  无答案:', JSON.stringify(c));
  check('⑥ 取消答案：一个答案行都没有', c.ans === 0, c.ans);
  check('⑥ 取消答案：也没有「我的作答」行', c.mine === 0, c.mine);
  check('⑥ 取消答案：解析照旧每题都有', c.sol === c.q && c.q > 0, c.sol + '/' + c.q);
  await popup.close();

  // ⑦ 两者都取消 = 纯题目册
  popup = await openWith(false, false);
  c = await docCounts(popup);
  console.log('  纯题目册:', JSON.stringify(c));
  check('⑦ 都取消：无答案无解析，仍保留全部题目', c.q === total && c.ans === 0 && c.sol === 0, JSON.stringify(c));
  await popup.close();

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
