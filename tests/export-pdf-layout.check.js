/**
 * 回归：「打印」→「导出 PDF」排版页 —— 2026-12-09d
 *
 * 用户诉求：
 *   把控制栏里的「打印」改成「导出 PDF」；点了以后按**当前筛选出来的题目**一键排版成漂亮文件。
 *
 * 实现口径（本项目）：
 *   新窗口里生成一份独立 A4 讲义（封面信息 + 连续编号 + 双栏选项 + 正确答案 + 解析），
 *   自动唤起打印面板，由浏览器「另存为 PDF」落成文件（文本可选中、体积小、不引第三方库）。
 *
 * 断言：
 *   ① 控制栏按钮文案为「导出 PDF」，旧「打印」按钮已不存在；
 *   ② 点按钮先弹「导出 PDF」选项框（答案 / 解析），确认后打开排版页；
 *   ③ 排版页题数 === 当前筛选结果题数（不是只导当前页）；
 *   ④ 页首只有「分区名」一个标题，meta 为「共 N 题 · 日期」，没有任何筛选条件胶囊
 *      （[2026-12-09e] 用户要求去掉「筛选题目与解析」「模块/年份/来源」这类文字描述）；
 *   ⑤ 每题有连续编号「第 i 题」、选项 ≥ 4 条、有「✅ 正确答案」、有「💡 解析」；
 *   ⑥ 排版页不含 App 的界面元素（无 #sidebar / .btn / #controls）；
 *   ⑦ 复盘态导出：题数 === 复盘池题数，且带「我的作答」行；
 *   ⑧ 排版页被浏览器拦截时改下载 HTML 的兜底不影响主流程（此处只验证主路径无异常）；
 *   ⑨ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-layout.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'export-pdf-test');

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

/* [2026-12-09e] 导出改成两段式：先弹「答案 / 解析」选项框，点「生成 PDF」才开新窗口。
   这里统一封装，避免每个场景都重复写等待逻辑。 */
async function openPdfViaOptions(page, opts) {
  await (await pdfBtn(page)).click();
  await page.waitForSelector('#pdfOptGo', { timeout: 8000 });
  if (opts && opts.withAnswer === false) await page.uncheck('#pdfWithAns');
  if (opts && opts.withSolution === false) await page.uncheck('#pdfWithSol');
  const [popup] = await Promise.all([
    page.waitForEvent('popup', { timeout: 25000 }),
    page.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc', { timeout: 20000 }); // [PDF 2026-12-15] 窗口在点击时先预开、内容异步写入
  await sleep(1200);
  return popup;
}

const docState = popup => popup.evaluate(() => {
  const qs = [...document.querySelectorAll('.q')];
  const first = qs[0] || null;
  return {
    title: document.title,
    h1: (document.querySelector('.head h1') || {}).textContent || '',
    meta: (document.querySelector('.head .meta') || {}).textContent || '',
    chips: document.querySelectorAll('.head .chips span').length,
    tip: !!document.querySelector('.tip'),
    count: qs.length,
    firstNo: first ? ((first.querySelector('.qn') || {}).textContent || '').trim() : null,
    opts: first ? first.querySelectorAll('.opts li').length : 0,
    ans: first ? !!first.querySelector('.ans') : false,
    ansText: first && first.querySelector('.ans') ? first.querySelector('.ans').textContent.trim() : null,
    sol: first ? !!first.querySelector('.sol') : false,
    mine: document.querySelectorAll('.mine').length,
    appChrome: !!(document.querySelector('#sidebar') || document.querySelector('#controls') || document.querySelector('.btn')),
    bodyFont: getComputedStyle(document.body).fontFamily
  };
});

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
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 16) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // ① 按钮文案
  const btns = await p.evaluate(() => [...document.querySelectorAll('#controls button')].map(x => x.textContent.trim()));
  check('① 控制栏有「导出 PDF」按钮', btns.some(t => t.indexOf('导出 PDF') >= 0), JSON.stringify(btns));
  check('① 旧「打印」按钮已移除', !btns.some(t => t === '打印'), JSON.stringify(btns));

  // ② 先做一次筛选：搜索「正确」之类的关键词（走真实搜索框）
  await p.fill('#searchBox', '正确');
  await p.click('#searchBtn');
  await sleep(1200);
  let filtered = await p.evaluate(() => filteredQuestions.length);
  if (filtered === 0 || filtered === 16) {   // 关键词不合适就退回「不筛选」场景，保证断言仍有意义
    await p.fill('#searchBox', '');
    await sleep(1000);
    filtered = await p.evaluate(() => filteredQuestions.length);
  }
  console.log('  当前筛选结果:', filtered, '题');

  // ②③ 点按钮 → 选项框 → 新窗口
  const popup = await openPdfViaOptions(p);
  check('② 点击后打开了排版页（新窗口）', !!popup, popup && popup.url());

  let d = await docState(popup);
  console.log('  排版页:', JSON.stringify({ h1: d.h1, meta: d.meta, count: d.count, firstNo: d.firstNo, opts: d.opts, ans: d.ans, sol: d.sol, font: d.bodyFont }));
  check('③ 排版页题数 = 筛选结果题数', d.count === filtered, d.count + ' vs ' + filtered);
  const zoneLabel = await p.evaluate(() => zoneName(activeZone));
  check('④ 页首标题只写分区名（无「筛选/复盘/题目与解析」字样）',
    d.h1 === zoneLabel && !/筛选|复盘|题目与解析/.test(d.h1), d.h1 + ' | zone=' + zoneLabel);
  check('④ meta 为「共 N 题 · 日期」且无「生成于」字样',
    d.meta.indexOf('共') >= 0 && /\d{4}-\d{2}-\d{2}/.test(d.meta) && d.meta.indexOf('生成于') < 0, d.meta);
  check('④ 页首没有任何筛选条件胶囊', d.chips === 0, d.chips);
  check('⑤ 首题为「第 1 题」', d.firstNo === '第 1 题', d.firstNo);
  check('⑤ 首题选项 ≥ 4 条', d.opts >= 4, d.opts);
  check('⑤ 首题有「✅ 正确答案」', d.ans === true && /正确答案/.test(String(d.ansText)), d.ansText);
  check('⑤ 首题有「💡 解析」块', d.sol === true, d.sol);
  check('⑥ 排版页不含 App 界面元素', d.appChrome === false, d.appChrome);
  check('⑥ 正文字体走衬线（打印可读）', /Songti|Source Han Serif|Noto Serif|SimSun|serif/i.test(String(d.bodyFont)), d.bodyFont);
  await popup.setViewportSize({ width: 900, height: 1200 });
  await popup.screenshot({ path: path.join(__dirname, '..', 'docs', '20261209-导出PDF排版页.png') });
  // 真正走一遍浏览器的「打印 → 另存为 PDF」引擎，验证 A4 分页与文本可选中。
  // 注意：排版页会自动唤起打印，headless 下该页会停在「打印中」状态（CDP 拒绝再次 printToPDF），
  //   所以这里把同一份 HTML 的自动打印脚本去掉，另开一页生成，验证的是排版与分页本身。
  try {
    const html = await popup.content();
    const neutral = html.replace(/window\.print\(\)/g, 'void 0');
    const p2 = await b.newPage();
    await p2.setContent(neutral, { waitUntil: 'load' });
    await sleep(500);
    await p2.pdf({ path: path.join(os.tmpdir(), 'export-pdf-sample.pdf'), format: 'A4', printBackground: true });
    const st = fs.statSync(path.join(os.tmpdir(), 'export-pdf-sample.pdf'));
    check('⑤ 打印引擎能产出 A4 PDF（文件非空）', st.size > 3000, st.size + ' bytes');
    await p2.close();
  } catch (e) {
    check('⑤ 打印引擎能产出 A4 PDF（文件非空）', false, e.message);
  }
  await popup.close();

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
  const popup2 = await openPdfViaOptions(p);
  d = await docState(popup2);
  console.log('  复盘排版页:', JSON.stringify({ h1: d.h1, count: d.count, mine: d.mine }));
  check('⑦ 复盘导出题数 = 复盘池题数', d.count === pool, d.count + ' vs ' + pool);
  check('⑦ 复盘导出页首同样只写分区名（无「复盘」字样）',
    d.h1 === zoneLabel && d.h1.indexOf('复盘') < 0, d.h1);
  check('⑦ 已作答的题带「我的作答」行', d.mine >= 1, d.mine);
  await popup2.close();

  check('⑨ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
