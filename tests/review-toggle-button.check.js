/**
 * 回归：「今日复盘 / 退出复盘」合并成一个切换按钮 —— 2026-11-26
 *
 * 用户诉求：
 *   ① 两个按钮合成一个：点一下进复盘，再点一下退出；
 *   ② 去掉独立「退出复盘」按钮后，控制栏按钮能整齐排成 3×3。
 *
 * 断言：
 *   ① DOM 里不再有 #reviewExitBtn；
 *   ② 行测分区可见按钮 = 9 个，手机网格 3 列、3 行、每行满 3 个、等宽；
 *   ③ 点按钮 → 进入复盘：文案变「退出复盘」、返回图标可见、日历图标隐藏、is-active 生效；
 *   ④ 复盘态按钮数仍为 9，仍是完整 3×3（不能少一格）；
 *   ⑤ 再点一次 → 退出复盘：文案回「今日复盘」、图标回日历、is-active 移除；
 *   ⑥ 无复盘池时点击只弹提示，状态与文案都不变；
 *   ⑦ 切分区时按钮复位；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-toggle-button.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-toggle-test');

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
  ['判断推理', '常识判断', '言语理解与表达', '数量关系'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 40) pool.push(q); });
  });
  if (pool.length < 40) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘按钮测试40题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘按钮测试40题', questionCount: out.length, questions: out }));
  return file;
}

const btnState = p => p.evaluate(() => {
  const b = document.getElementById('reviewEntryBtn');
  if (!b) return null;
  const lb = b.querySelector('.review-label');
  const icIn = b.querySelector('.rv-ic-in');
  const icOut = b.querySelector('.rv-ic-out');
  const vis = el => !!el && getComputedStyle(el).display !== 'none';
  return {
    label: lb ? lb.textContent.trim() : null,
    inVisible: vis(icIn),
    outVisible: vis(icOut),
    active: b.classList.contains('is-active'),
    reviewing: b.classList.contains('is-reviewing'),
    reviewMode: (typeof reviewMode !== 'undefined') ? !!reviewMode : null
  };
});

const gridState = p => p.evaluate(() => {
  const grid = document.querySelector('#controls .controls-grid');
  const cs = getComputedStyle(grid);
  const btns = [...grid.querySelectorAll('.btn')].filter(b => getComputedStyle(b).display !== 'none');
  const rows = {};
  btns.forEach(b => {
    const r = b.getBoundingClientRect();
    const key = Math.round(r.top);
    (rows[key] = rows[key] || []).push({ w: Math.round(r.width), left: Math.round(r.left), text: b.textContent.trim().slice(0, 8) });
  });
  const keys = Object.keys(rows).map(Number).sort((a, b) => a - b);
  return {
    cols: cs.gridTemplateColumns.split(' ').filter(Boolean).length,
    count: btns.length,
    rowCount: keys.length,
    perRow: keys.map(k => rows[k].length),
    widths: keys.map(k => [...new Set(rows[k].map(x => x.w))]),
    texts: btns.map(b => b.textContent.trim().slice(0, 6))
  };
});

const clickBtn = async p => {
  await p.evaluate(() => document.getElementById('reviewEntryBtn').scrollIntoView({ block: 'center' }));
  await sleep(200);
  const c = await p.evaluate(() => {
    const r = document.getElementById('reviewEntryBtn').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c.x, c.y);
  await sleep(500);
};

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 40 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  const dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // 造 2 道「已到期」的错题，保证复盘池非空
  const seeded = await p.evaluate(() => {
    const qs = getZoneQuestions('gk', '__all__');
    const now = Date.now();
    [qs[0], qs[1]].forEach(q => {
      wrongSet['gk'][q._key] = true;
      reviewState['gk'][q._key] = {
        attempts: 1, correctCount: 0, wrongCount: 1,
        reviewCount: 0, reviewCorrectCount: 0, reviewWrongCount: 0,
        streak: 0, mastery: 'learning', masterIntervalIdx: 0,
        lastReviewAt: null, nextReviewAt: now - 60000, createdAt: now - 86400000
      };
    });
    return buildReviewPool('gk').length;
  });
  console.log('  复盘池:', seeded);
  await sleep(300);

  // ① DOM 里不再有独立退出按钮
  const hasExit = await p.evaluate(() => !!document.getElementById('reviewExitBtn'));
  check('① 独立「退出复盘」按钮已从 DOM 移除', hasExit === false);

  // ② 3×3 整齐排布
  let g = await gridState(p);
  console.log('  网格:', JSON.stringify({ cols: g.cols, count: g.count, rowCount: g.rowCount, perRow: g.perRow }));
  console.log('  按钮:', JSON.stringify(g.texts));
  check('② 网格 3 列', g.cols === 3, g.cols);
  check('② 可见按钮 9 个', g.count === 9, g.count);
  check('② 排成 3 行', g.rowCount === 3, g.rowCount);
  check('② 每行 3 个（无残行）', g.perRow.length === 3 && g.perRow.every(n => n === 3), JSON.stringify(g.perRow));
  check('② 每行内按钮等宽', g.widths.every(ws => ws.length === 1), JSON.stringify(g.widths));

  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await p.locator('#controls').screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-复盘按钮合并-未进入.png') });

  // ③ 点一下 → 进入复盘
  let s0 = await btnState(p);
  check('③ 初始文案为「今日复盘」', s0.label === '今日复盘', s0.label);
  check('③ 初始为日历图标', s0.inVisible && !s0.outVisible, JSON.stringify([s0.inVisible, s0.outVisible]));

  await clickBtn(p);
  let s1 = await btnState(p);
  console.log('  进入后:', JSON.stringify(s1));
  check('③ 进入复盘（reviewMode = true）', s1.reviewMode === true);
  check('③ 文案变「退出复盘」', s1.label === '退出复盘', s1.label);
  check('③ 图标切为返回箭头', !s1.inVisible && s1.outVisible, JSON.stringify([s1.inVisible, s1.outVisible]));
  check('③ 按钮高亮（is-active）', s1.active === true && s1.reviewing === true);

  // ④ 复盘态仍是完整 3×3
  g = await gridState(p);
  console.log('  复盘中网格:', JSON.stringify({ count: g.count, rowCount: g.rowCount, perRow: g.perRow }));
  check('④ 复盘态按钮仍 9 个', g.count === 9, g.count);
  check('④ 复盘态仍 3 行 × 3 列', g.rowCount === 3 && g.perRow.every(n => n === 3), JSON.stringify(g.perRow));

  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await p.locator('#controls').screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-复盘按钮合并-复盘中.png') });

  // ⑤ 再点一下 → 退出复盘
  await clickBtn(p);
  let s2 = await btnState(p);
  console.log('  退出后:', JSON.stringify(s2));
  check('⑤ 退出复盘（reviewMode = false）', s2.reviewMode === false);
  check('⑤ 文案回「今日复盘」', s2.label === '今日复盘', s2.label);
  check('⑤ 图标回日历', s2.inVisible && !s2.outVisible, JSON.stringify([s2.inVisible, s2.outVisible]));
  check('⑤ 高亮移除', s2.active === false && s2.reviewing === false);

  // ⑥ 复盘池为空 → 只弹提示，状态不变
  await p.evaluate(() => { wrongSet['gk'] = {}; reviewState['gk'] = {}; });
  dialogs.length = 0;
  await clickBtn(p);
  let s3 = await btnState(p);
  check('⑥ 空池点击弹提示', dialogs.length === 1, JSON.stringify(dialogs));
  check('⑥ 空池点击不改状态与文案', s3.reviewMode === false && s3.label === '今日复盘');

  // ⑦ 切分区复位：重新造池 → 进入复盘 → 切到另一个分区
  await p.evaluate(() => {
    const qs = getZoneQuestions('gk', '__all__');
    const now = Date.now();
    wrongSet['gk'][qs[2]._key] = true;
    reviewState['gk'][qs[2]._key] = {
      attempts: 1, correctCount: 0, wrongCount: 1,
      reviewCount: 0, reviewCorrectCount: 0, reviewWrongCount: 0,
      streak: 0, mastery: 'learning', masterIntervalIdx: 0,
      lastReviewAt: null, nextReviewAt: now - 60000, createdAt: now - 86400000
    };
  });
  await clickBtn(p);
  let s4 = await btnState(p);
  check('⑦ 再次进入复盘成功', s4.reviewMode === true);
  await p.evaluate(() => switchZone('mk'));
  await sleep(1200);
  let s5 = await btnState(p);
  check('⑦ 切分区后按钮复位', s5.reviewMode === false && s5.label === '今日复盘', JSON.stringify(s5));

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
