/**
 * 回归：键盘弹起（可视区变矮）时，筛选面板不许被压矮 —— 2026-12-01
 *
 * 背景（用户手机截图 + 原话）：
 *   「我点击搜索的时候，它那个面板就会缩小，就很容易误触，就得重新再点一下，
 *     我希望我点击搜索的时候，它那个长度和高度保持不变。」
 *   现象：点开「全部来源」→ 点搜索框打字，键盘把 visualViewport.height 从 ~850 压到 ~450，
 *   qfPlacePanel 按 vh 重算 maxHeight，面板从 440px 缩成一两行；缩小后位置还贴着题目区，容易误触。
 *
 * 修复（2026-12-01，后于 2026-12-20 调整）：qfPlacePanel 记住面板「正常态」的高度上限，
 *   键盘弹起沿用旧上限、面板高度不塌；2026-12-20 起用户要求「打字时面板不要往上提」，
 *   弹起态改为冻结在正常态位置（不再整体上移贴键盘底边），下半部分可能被键盘遮住属预期。
 *   视口恢复后自动重算并覆盖旧锁，因此不需要额外的开关面板重置逻辑。
 *
 * 断言：
 *   ① 正常态面板高度 = min(0.68·vh, 440)（或受下方空间限制），且完整可见；
 *   ② 视口高度 844 → 420（模拟键盘弹起）后，面板高度 ≥ 正常态的 85%（不塌成一行）；
 *   ③ 弹起态面板位置与高度保持正常态（2026-12-20：不上提、不贴底，顶部仍在原处）；
 *   ④ 视口恢复 844 后，面板高度回到正常态（±3px），不残留矮高度；
 *   ⑤ 全程面板不关闭、无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-keyboard-keep-height.check.js
 */
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 40 个来源，保证面板内容高度远超 440，量到的才是「上限」而不是内容高度 */
const N_SRC = 40;
const Q_PER = 2;

function buildFixture() {
  const qs = [];
  for (let s = 0; s < N_SRC; s++) {
    const tpl = '2026年国考第' + (s + 1) + '季行测模考大赛（地市级）';
    for (let i = 1; i <= Q_PER; i++) {
      qs.push({
        id: 'kb' + qs.length,
        content: tpl + '第' + i + '题：关于键盘弹起时面板高度的说法正确的是？',
        options: ['甲', '乙', '丙', '丁'],
        answer: 'A',
        type: 1,
        source: tpl + '第' + i + '题'
      });
    }
  }
  const fp = path.join(os.tmpdir(), '行测真题_键盘高度测试.json');
  fs.writeFileSync(fp, JSON.stringify({ questions: qs }));
  return fp;
}

(async () => {
  const fixture = buildFixture();
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  /* 手机尺寸（iPhone 17 逻辑分辨率 393×852，取接近值即可） */
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await p.evaluate(() => !!(index.gk && index.gk.length))) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const openPanel = () => p.evaluate(() => {
    const inp = document.getElementById('sourceFilter');
    const r = inp.getBoundingClientRect();
    document.getElementById('filterBar').dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 }));
  });
  const geo = () => p.evaluate(() => {
    const el = document.querySelector('#qfSourcePanel');
    const r = el.getBoundingClientRect();
    return {
      open: el.classList.contains('open'),
      h: Math.round(r.height),
      top: Math.round(r.top),
      maxH: el.style.maxHeight,
      vh: (window.visualViewport && window.visualViewport.height) || window.innerHeight,
      rows: document.querySelectorAll('#qfSourcePanel .qf-opt').length
    };
  });

  await openPanel();
  await sleep(500);
  let g0 = await geo();
  const want0 = Math.min(Math.round(g0.vh * 0.68), 440);
  check('① 面板已打开', g0.open === true, JSON.stringify({ open: g0.open }));
  check('① 正常态高度 = min(0.68·vh, 440)', Math.abs(g0.h - want0) <= 3,
    JSON.stringify({ h: g0.h, want: want0, vh: g0.vh }));
  check('① 正常态完整落在可视区内', g0.top >= 0 && g0.top + g0.h <= g0.vh - 12 + 2,
    JSON.stringify({ top: g0.top, h: g0.h, vh: g0.vh }));

  /* 模拟「点搜索框 + 键盘弹起」：可视区高度掉到 420 */
  await p.click('#qfSourcePanel .qf-search-input');
  await sleep(250);
  await p.setViewportSize({ width: 390, height: 420 });
  await sleep(600);
  let g1 = await geo();
  check('② 键盘弹起后面板未被压矮（≥ 正常态 85%）', g1.h >= g0.h * 0.85,
    JSON.stringify({ before: g0.h, after: g1.h }));
  check('② 弹起态不是一两行（行数 ≥ 3）', g1.rows >= 3, String(g1.rows));
  check('③ 弹起态位置与高度保持不变（不上提：top 与正常态 ±2px）', Math.abs(g1.top - g0.top) <= 2,
    JSON.stringify({ before: g0.top, after: g1.top, vh: g1.vh }));
  check('③ 弹起时面板没被翻到输入框上方（top ≥ 12）', g1.top >= 12, String(g1.top));
  check('③ 面板保持打开', g1.open === true);

  /* 键盘收起：视口恢复 */
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(600);
  const g2 = await geo();
  check('④ 视口恢复后面板高度回到正常态', Math.abs(g2.h - g0.h) <= 3,
    JSON.stringify({ before: g0.h, after: g2.h }));
  check('④ 恢复后位置也回到输入框下方', Math.abs(g2.top - g0.top) <= 3,
    JSON.stringify({ before: g0.top, after: g2.top }));

  check('⑤ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
