/**
 * 回归：电脑端控制栏（筛选上方那 9 个功能按钮）任何窗口宽度都是 3×3 —— 2026-12-09h
 *
 * 用户复报（2026-12-09 19:26）：
 *   「电脑端最大屏时，筛选上面那些功能不是按筛选的 3×3 排的；只有把窗口缩小到一定宽度才变 3×3。
 *    现在最大屏反而是堆叠的。」
 *
 * 根因：电脑端网格写的是 `repeat(auto-fill, minmax(160px, 1fr))`，列数由容器宽度算出来。
 *   1920px 视口下容器约 1852px ⇒ 排到 8 列，9 个按钮变成「8+1」两行；窗口缩到 ~600px 才降成 3 列。
 *
 * 断言（视口 2560 / 1920 / 1600 / 1280 / 1024 / 900 / 769 / 768 / 430 逐一量）：
 *   ① 计算样式 grid-template-columns 恰好 3 段（= 3 列）；
 *   ② 9 个可见 `.btn` 的行分布是 [3,3,3]（每行 3 个、共 3 行）；
 *   ③ 三列宽度彼此相等（±1px）；
 *   ④ 筛选栏仍为 3 列（与按钮区同一套 3 列节奏）；
 *   ⑤ 819/769 窄桌（刚进电脑端断点）也仍 3 列，不得退化；
 *   ⑥ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/controls-grid-3x3.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.join(__dirname, '..');
const APP = 'file://' + encodeURI(path.join(ROOT, 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'controls-grid-3x3');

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
  ['判断推理', '常识判断'].forEach(mod => (by[mod] || []).forEach(q => { if (pool.length < 6) pool.push(q); }));
  if (pool.length < 4) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2027年四川省考 第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_控制栏栅格6题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_控制栏栅格6题', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', async d => { await d.dismiss(); });

  await page.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await page.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await page.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 4) break;
  }
  await page.evaluate(() => switchZone('gk'));
  await sleep(1200);

  const measure = () => page.evaluate(() => {
    const g = document.querySelector('#controls .controls-grid');
    if (!g) return { err: 'no grid' };
    const btns = [...g.querySelectorAll('.btn')].filter(b => b.offsetParent !== null);
    const rows = {};
    btns.forEach(b => { const t = Math.round(b.getBoundingClientRect().top); rows[t] = (rows[t] || 0) + 1; });
    const cs = getComputedStyle(g);
    const cols = cs.gridTemplateColumns.split(' ').filter(Boolean).map(v => Math.round(parseFloat(v)));
    const fb = document.getElementById('filterBar');
    const fbCols = getComputedStyle(fb).gridTemplateColumns.split(' ').filter(Boolean);
    return {
      cols, rowCounts: Object.keys(rows).sort((a, b) => a - b).map(k => rows[k]),
      btnCount: btns.length, fbColCount: fbCols.length
    };
  });

  console.log('\n【① 各宽度列数 / 行分布】');
  for (const w of [2560, 1920, 1600, 1280, 1024, 900, 819, 769, 768, 430]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await sleep(450);
    const m = await measure();
    if (m.err) { check(w + 'px 找到网格', false, m.err); continue; }
    const same3 = m.cols.length === 3 && m.cols.every(v => Math.abs(v - m.cols[0]) <= 1);
    const rows3 = m.btnCount === 9 && JSON.stringify(m.rowCounts) === '[3,3,3]';
    check(w + 'px 三列等宽 + 9 按钮 3/3/3', same3 && rows3,
      `cols=${JSON.stringify(m.cols)} rows=${JSON.stringify(m.rowCounts)} btn=${m.btnCount}`);
    check(w + 'px 筛选栏仍 3 列', m.fbColCount === 3, 'fbCols=' + m.fbColCount);
  }

  // ③ 大屏专项：回归到用户报的 1920 / 2560 两个宽度再确认一次（防止 setViewportSize 抖动）
  for (const w of [1920, 2560]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await sleep(600);
    const m = await measure();
    check('③ ' + w + 'px 复测仍是 3×3',
      m.cols && m.cols.length === 3 && JSON.stringify(m.rowCounts) === '[3,3,3]',
      m.err || `cols=${JSON.stringify(m.cols)} rows=${JSON.stringify(m.rowCounts)}`);
  }

  console.log('\n【④ 无 JS 报错】');
  check('④ 无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + (fails ? `❌ 失败 ${fails} 项` : '✅ 全部通过'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
