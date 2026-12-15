/**
 * 回归：复盘模式与「自动解析 / 显示-隐藏解析」联动 —— 2026-12-09d
 *
 * 用户诉求：
 *   进入复盘后，上方「自动解析：开/关」要能作用于复盘里的题；
 *   每道题也要有「展开解析 / 关闭解析」，且开合状态不被重渲染打回。
 *
 * 断言：
 *   ① 进入复盘、作答一题后：默认（自动解析=开）解析展开，按钮为「隐藏解析」（文字 + SVG 书本图标）；
 *   ② 点上方「自动解析」→ 变关：复盘立即重画，解析收起、按钮变「显示解析」；
 *   ③ 点题目上的「显示解析」→ 解析展开，按钮变「隐藏解析」；
 *   ④ 手动展开后重渲染（renderReviewQuestions）→ 仍保持展开（override 不被默认值覆盖）；
 *   ⑤ 再点上方「自动解析」→ 变开：解析回到展开；
 *   ⑥ 按钮文案与 localStorage(qz_auto_solution) 同步；
 *   ⑦ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-autosolution-link.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-autosolution-test');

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
    (by[mod] || []).forEach(q => { if (pool.length < 20) pool.push(q); });
  });
  // 只保留有解析的题，才能验证解析块的显示逻辑
  const withSol = pool.filter(q => q.solution && String(q.solution).trim().length > 20);
  if (withSol.length < 6) return null;
  const out = withSol.slice(0, 12).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘解析联动12题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘解析联动12题', questionCount: out.length, questions: out }));
  return file;
}

const solState = p => p.evaluate(() => {
  const card = document.querySelector('#content .question');
  if (!card) return null;
  const sol = card.querySelector('.q-solution');
  const btn = card.querySelector('.q-solution-toggle');
  const autoBtn = document.getElementById('toggleAutoSolutionBtn');
  return {
    hasSol: !!sol,
    shown: !!(sol && sol.classList.contains('show')),
    btnText: btn ? btn.textContent.trim() : null,
    btnSvg: btn ? !!btn.querySelector('svg.ui-ico[data-ico="book-open"]') : false,
    auto: (typeof autoShowSolution !== 'undefined') ? autoShowSolution : null,
    autoLabel: autoBtn ? (autoBtn.querySelector('.ctl-label') || autoBtn).textContent.trim() : null,
    solOpen: (typeof reviewSession !== 'undefined' && reviewSession) ? JSON.stringify(reviewSession.solOpen || null) : null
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
  await p.evaluate(() => { try { localStorage.removeItem('qz_auto_solution'); } catch (e) {} });
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 12) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // 正常做 1 题，制造非空复盘池
  await p.evaluate(() => {
    const opt = document.querySelector('#content .question .q-options .option');
    if (opt) opt.click();
  });
  await sleep(600);

  await p.evaluate(() => startReview());
  await sleep(900);
  const inReview = await p.evaluate(() => !!reviewMode);
  check('前置：已进入复盘', inReview === true);

  // 复盘里作答第一题（作答后才出现解析块）
  await p.evaluate(() => {
    const card = document.querySelector('#content .question');
    const opt = card && card.querySelector('.q-options .option');
    if (opt) opt.click();
  });
  await sleep(700);

  let st = await solState(p);
  console.log('  作答后:', JSON.stringify(st));
  check('① 自动解析默认开、解析默认展开', st && st.auto === true && st.shown === true, JSON.stringify(st));
  check('① 按钮为「隐藏解析」且带 SVG 书本图标', st && st.btnText === '隐藏解析' && st.btnSvg, st && (st.btnText + ' / svg=' + st.btnSvg));

  // ② 点上方「自动解析」→ 关
  await p.evaluate(() => document.getElementById('toggleAutoSolutionBtn').click());
  await sleep(700);
  st = await solState(p);
  console.log('  关自动解析后:', JSON.stringify(st));
  check('② 复盘立即重画：解析收起', st && st.auto === false && st.hasSol === true && st.shown === false, JSON.stringify(st));
  check('② 按钮变「显示解析」', st && st.btnText === '显示解析' && st.btnSvg, st && (st.btnText + ' / svg=' + st.btnSvg));
  check('② 上方按钮文案同步为「关」', st && /关/.test(String(st.autoLabel)), st && st.autoLabel);

  // ③ 手动展开
  await p.evaluate(() => {
    const btn = document.querySelector('#content .question .q-solution-toggle');
    if (btn) btn.click();
  });
  await sleep(400);
  st = await solState(p);
  check('③ 手动展开生效', st && st.shown === true && st.btnText === '隐藏解析', JSON.stringify(st));
  check('③ 手动状态记入 reviewSession.solOpen', st && st.solOpen && st.solOpen !== 'null', st && st.solOpen);

  // ④ 重渲染后保持
  await p.evaluate(() => renderReviewQuestions());
  await sleep(600);
  st = await solState(p);
  check('④ 重渲染后仍展开（override 未被默认值覆盖）', st && st.shown === true, JSON.stringify(st));

  // ⑤ 再点上方 → 开
  await p.evaluate(() => document.getElementById('toggleAutoSolutionBtn').click());
  await sleep(700);
  st = await solState(p);
  console.log('  开自动解析后:', JSON.stringify(st));
  check('⑤ 恢复自动解析后解析展开', st && st.auto === true && st.shown === true, JSON.stringify(st));
  check('⑤ 本场手动开合记录已清空', st && st.solOpen === 'null', st && st.solOpen);

  // ⑥ localStorage 同步
  const saved = await p.evaluate(() => localStorage.getItem('qz_auto_solution'));
  check('⑥ localStorage[qz_auto_solution] = 1', saved === '1', saved);

  check('⑦ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
