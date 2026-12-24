/**
 * 回归：搜索浮动导航「滑动屏幕时不飘」—— 2026-11-26
 *
 * 用户反馈：滑动屏幕时固定导航会飘动。
 *
 * 成因（两条，都已修）：
 *   ① 默认态用 CSS `top:50% + translateY(-50%)` 定位。手机滑动时地址栏收起/展开会改
 *      innerHeight，百分比基准跟着变 ⇒ 整块上下跳一次。
 *   ② iOS 惯性滚动期间，留在普通合成层里的 position:fixed 元素会被滚动线程带着视觉漂移。
 *
 * 修法：
 *   · 默认态也走 JS 算出的 px（.is-auto），不再依赖百分比；
 *   · 加 translate3d(0,0,0) 提升为独立合成层；
 *   · resize 只在「宽度变化」时重排，只变高度（地址栏/键盘）时位置不动，
 *     除非整块跑出下边界才夹回。
 *
 * 断言：
 *   A 默认态：is-auto 且 left/top 是 px；贴右侧、垂直居中
 *   B 滚动多个位置（含回到顶部）→ rect 完全不动
 *   C 视口高度变（模拟地址栏收放）→ rect.top 不变  ← 这条是修复的核心
 *   D 视口宽度变（旋转）→ 重新右侧居中，且仍在视口内
 *   E 拖动后：滚动 / 高度变化都不动，记忆位置仍在
 *   F 全程无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/search-float-stable.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'search-float-stable-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, timeout = 12000, interval = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return true;
    await sleep(interval);
  }
  return false;
}

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const out = src.questions.slice(0, 24);
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_浮动导航稳定测试.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_浮动导航稳定测试', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  const rectOf = () => p.evaluate(() => {
    const n = document.getElementById('searchFloatNav');
    const r = n.getBoundingClientRect();
    return {
      x: Math.round(r.left), y: Math.round(r.top),
      w: Math.round(r.width), h: Math.round(r.height),
      rightGap: Math.round(window.innerWidth - r.right),
      cls: n.className, styleLeft: n.style.left, styleTop: n.style.top,
      iw: window.innerWidth, ih: window.innerHeight
    };
  });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.evaluate(() => switchZone('gk'));
  await sleep(600);
  await p.setInputFiles('#fileInput', [fixture]);
  await waitFor(async () => (await p.evaluate(() => getZoneQuestions('gk', '__all__').length)) >= 12);
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);
  await p.evaluate(() => { try { localStorage.removeItem('qz_search_float_pos_v1'); } catch (e) {} });

  await p.fill('#searchBox', '年');
  await p.click('#searchBtn');
  await sleep(1200);
  await waitFor(async () => (await p.evaluate(() => {
    const n = document.getElementById('searchFloatNav');
    return getComputedStyle(n).display === 'flex';
  })));

  /* ---------------- A 默认态 ---------------- */
  const a = await rectOf();
  console.log('  默认态：' + JSON.stringify(a));
  check('A1 默认态用 px 定位（.is-auto + inline left/top）',
    /is-auto/.test(a.cls) && /px$/.test(a.styleLeft) && /px$/.test(a.styleTop),
    a.cls + ' / ' + a.styleLeft + ',' + a.styleTop);
  check('A2 默认态贴右侧（右距 ≤ 12px）', a.rightGap <= 12, a.rightGap + 'px');
  check('A3 默认态垂直居中（±3px）',
    Math.abs(a.y - (a.ih - a.h) / 2) <= 3, a.y + ' vs ' + Math.round((a.ih - a.h) / 2));

  /* ---------------- B 滚动不动 ---------------- */
  const ys = [0, 300, 900, 1600, 2400, 700, 0];
  const tops = [], lefts = [];
  for (const y of ys) {
    await p.evaluate(v => window.scrollTo(0, v), y);
    await sleep(220);
    const r = await rectOf();
    tops.push(r.y); lefts.push(r.x);
  }
  const topSpread = Math.max(...tops) - Math.min(...tops);
  const leftSpread = Math.max(...lefts) - Math.min(...lefts);
  console.log('  滚动各位置 top：' + JSON.stringify(tops));
  check('B1 滚动时纵向纹丝不动（top 极差 = 0）', topSpread === 0, topSpread + 'px');
  check('B2 滚动时横向纹丝不动（left 极差 = 0）', leftSpread === 0, leftSpread + 'px');

  /* ---------------- C 视口高度变（地址栏收放） ---------------- */
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);
  const beforeH = await rectOf();
  await p.setViewportSize({ width: 390, height: 760 });   /* 模拟地址栏展开：可视高变小 84px */
  await sleep(600);
  const afterSmall = await rectOf();
  console.log('  高度 844 → 760：top ' + beforeH.y + ' → ' + afterSmall.y);
  check('C1 高度变小后 top 不变（旧版会跟着跳约 42px）',
    afterSmall.y === beforeH.y, beforeH.y + ' → ' + afterSmall.y);
  check('C2 高度变小后仍在视口内',
    afterSmall.y + afterSmall.h <= afterSmall.ih + 1, (afterSmall.y + afterSmall.h) + ' / ' + afterSmall.ih);

  await p.setViewportSize({ width: 390, height: 844 });   /* 地址栏收起回去 */
  await sleep(600);
  const afterBig = await rectOf();
  check('C3 高度变回后 top 仍不变', afterBig.y === beforeH.y, beforeH.y + ' → ' + afterBig.y);

  /* ---------------- D 宽度变（旋转） ---------------- */
  await p.setViewportSize({ width: 1280, height: 844 });
  await sleep(600);
  const wide = await rectOf();
  console.log('  宽度 390 → 1280：' + JSON.stringify({ x: wide.x, y: wide.y, rightGap: wide.rightGap }));
  check('D1 宽度变化后重新贴右侧（右距 ≤ 12px）', wide.rightGap <= 12, wide.rightGap + 'px');
  check('D2 宽度变化后仍在视口内',
    wide.x >= 0 && wide.x + wide.w <= wide.iw + 1, wide.x + '+' + wide.w + ' / ' + wide.iw);
  check('D3 宽度变化后垂直居中（±3px）',
    Math.abs(wide.y - (wide.ih - wide.h) / 2) <= 3, wide.y);

  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(600);

  /* ---------------- E 拖动后同样不飘 ---------------- */
  const start = await rectOf();
  await p.mouse.move(start.x + Math.round(start.w / 2), start.y + 10);
  await p.mouse.down();
  await p.mouse.move(start.x + Math.round(start.w / 2) - 140, start.y + 10 + 120, { steps: 12 });
  await p.mouse.up();
  await sleep(600);
  const dragged = await rectOf();
  check('E1 拖动后进入 is-pinned', /is-pinned/.test(dragged.cls), dragged.cls);

  const dTops = [];
  for (const y of [0, 500, 1200, 500, 0]) {
    await p.evaluate(v => window.scrollTo(0, v), y);
    await sleep(200);
    dTops.push((await rectOf()).y);
  }
  check('E2 拖动后滚动仍不动（top 极差 = 0）',
    Math.max(...dTops) - Math.min(...dTops) === 0, JSON.stringify(dTops));

  await p.setViewportSize({ width: 390, height: 780 });
  await sleep(600);
  const dAfterH = await rectOf();
  check('E3 拖动后高度变化仍不动', dAfterH.y === dragged.y, dragged.y + ' → ' + dAfterH.y);

  const saved = await p.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('qz_search_float_pos_v1') || 'null'); } catch (e) { return null; }
  });
  check('E4 拖动位置仍在记忆里（高度变化不会误写）',
    !!saved && Math.abs(saved.top - dragged.y) <= 2, JSON.stringify(saved));

  /* ---------------- F ---------------- */
  check('F1 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  const shot = path.join(__dirname, '..', 'docs', '20261126-浮动导航-滑动不飘.png');
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(400);
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await p.screenshot({ path: shot });

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
