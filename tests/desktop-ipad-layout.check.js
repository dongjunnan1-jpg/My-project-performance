/**
 * 回归：电脑 / iPad 主界面统一布局（2026-12-17e）
 *
 * 用户反馈（桌面截图）：
 *   「当前这个在电脑上显示不和谐。根据苹果设计给我弄好以及 iPad，都要显示一致。
 *    之前手机上显示的不改动。」
 *
 * 改前根因（实测）：
 *   ① .pp-card 在 ≥769px 被写死 width:700px，header-pp 又是纵向 flex ⇒ 两张状态卡
 *      上下堆叠成两行，顶栏高 300px，左右大片空白；且 700px 固定宽与其它整宽区块不同宽；
 *   ② .container 被 overflow 修复改成 max-width:100%，所有行拉满整屏（1440 下宽 1400px），
 *      统计卡却限宽 640px 居中 ⇒ 中间浮着一个窄孤岛；模块/上传/搜索/控制按钮都被拉成长条；
 *   ③ iPad 竖屏 744~768px 落入手机断点，与 834+ 电脑模式两种长相；
 *   ④ 744~1159px 左上固定菜单键压住标题 H1 开头的字母。
 *
 * 改后（index.html 末尾 @media (min-width:700px)，手机 <700px 零改动）：
 *   C 内容列：.container 限宽 1080 居中，左右边距与所有区块一致；
 *   H 顶栏：高度 ≤180，两张状态卡同一行、等宽、等高；H1 不被左上菜单键遮挡；
 *   T 分区标签：7 个同排等宽等高 64px；统计卡与内容列同宽（不再 640 孤岛）；
 *   M 子模块：7 个按钮同排等宽；U 上传区 4 控件同排等宽；
 *   G 控制栏保持 3 列等宽（2026-12-09h 铁律不回退）；F 筛选栏保持 3 列；
 *   P 手机 390/430 仍是原手机布局（标题 56px、卡片上下堆叠、标签高 84、统计卡 366px）；
 *   X 全程无横向溢出、无 pageerror；触屏 iPad（pc-touch）同样成立。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/desktop-ipad-layout.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  if (!ok) fails++;
};

// 7 个模块（全部 + 6 个模块名）以还原用户截图中的子模块行
const MODULES = ['常识判断', '政治理论', '言语理解与表达', '数量关系', '判断推理', '资料分析'];
const FIXTURE = path.join(os.tmpdir(), 'qz_desktop_ipad_layout_fixture.json');
fs.writeFileSync(FIXTURE, JSON.stringify({
  name: '电脑平板布局回归_7模块',
  _zone: 'gk',
  questionCount: MODULES.length,
  questions: MODULES.map((m, i) => ({
    id: 'layout-probe-' + i,
    content: '<p>第 ' + (i + 1) + ' 题：用于验证电脑与 iPad 统一布局。</p>',
    accessories: [{ options: ['甲', '乙', '丙', '丁'] }],
    correctAnswer: { choice: '0', type: 201 },
    solution: '<p>解析文本。</p>',
    source: '布局回归 ' + (i + 1),
    bigCategory: m, subCategory: m, leafCategory: m
  }))
}), 'utf8');

const measure = () => {
  const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
  const q = s => document.querySelector(s);
  const qa = s => Array.from(document.querySelectorAll(s));
  const container = q('.container');
  const header = q('.header');
  const h1 = q('.header h1');
  const h1cs = getComputedStyle(h1);
  const ppCards = qa('#progressPanel .pp-card').map(box);
  const tabs = qa('#zoneTabs .zone-tab').map(box);
  const mods = qa('#moduleBar .module-btn').map(box);
  const ups = qa('#uploadZone > *').filter(e => getComputedStyle(e).display !== 'none').map(box);
  const grid = q('#controls .controls-grid');
  const gridBtns = qa('#controls .controls-grid .btn').filter(e => e.offsetParent !== null);
  const gridCols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  const filter = q('.filter-bar');
  const filterCols = getComputedStyle(filter).gridTemplateColumns.split(' ').filter(Boolean).length;
  const stats = q('#zoneStats');
  const drawer = q('#drawerToggle');
  const drawerBox = drawer && getComputedStyle(drawer).display !== 'none' ? box(drawer) : null;
  const h1TextRange = document.createRange(); h1TextRange.selectNodeContents(h1);
  const h1TextRect = h1TextRange.getBoundingClientRect();
  const h1TextLeft = h1TextRect.left;
  const h1TextCenter = h1TextRect.left + h1TextRect.width / 2;
  const ns = c => getComputedStyle(c).backgroundColor;
  return {
    body: document.body.className,
    vw: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
    container: box(container),
    header: box(header),
    h1: Object.assign(box(h1), { fs: h1cs.fontSize, align: h1cs.textAlign, textLeft: Math.round(h1TextLeft), textCenter: Math.round(h1TextCenter) }),
    drawer: drawerBox,
    ppCards,
    tabs, mods, ups,
    stats: box(stats),
    gridCols, gridBtns: gridBtns.length,
    gridBtnW: gridBtns.map(b => Math.round(b.getBoundingClientRect().width)),
    filterCols,
    filter: box(filter),
    controls: box(q('#controls'))
  };
};

const eqWithin = (arr, tol) => arr.every(v => Math.abs(v - arr[0]) <= tol);
const oneRow = boxes => boxes.every(b => Math.abs(b.y - boxes[0].y) <= 1);

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });

  // ---------- A：电脑 / iPad 宽度 ----------
  const WIDTHS = [1440, 1280, 1024, 834, 820, 768, 744, 700];
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(String(e)));
    await p.goto(APP, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
    await p.setInputFiles('#fileInput', FIXTURE);
    await p.waitForFunction(() => document.querySelectorAll('.module-bar .module-btn').length >= 7, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1600);
    await p.evaluate(() => { const b = document.querySelector('button'); void b; });
    const okBtn = await p.$('button:has-text("知道了")');
    if (okBtn) { await okBtn.click().catch(() => {}); await p.waitForTimeout(200); }
    const m = await p.evaluate(measure);

    check(`${w}px 容器限宽 1080 且左右居中（边距相等）`,
      m.container.w <= 1080 && Math.abs(m.container.x - (m.vw - m.container.right)) <= 1, m.container);

    check(`${w}px 顶栏紧凑（高 ≤ 185）`,
      m.header.h <= 185, m.header.h);

    check(`${w}px 两张状态卡同行、等宽、等高`,
      m.ppCards.length === 2 && oneRow(m.ppCards) &&
      Math.abs(m.ppCards[0].w - m.ppCards[1].w) <= 1 &&
      Math.abs(m.ppCards[0].h - m.ppCards[1].h) <= 1 &&
      m.ppCards.every(c => c.w >= 280 && c.w <= 520 && c.w !== 700), m.ppCards);

    check(`${w}px 标题 Helium 保持居中（文字中心 = 容器中心）且未被左上菜单键遮挡`,
      m.h1.align === 'center' &&
      Math.abs(m.h1.textCenter - (m.container.x + m.container.w / 2)) <= 2 &&
      (!m.drawer || m.h1.textLeft >= m.drawer.right + 4),
      { align: m.h1.align, textCenter: m.h1.textCenter, containerCenter: m.container.x + m.container.w / 2, textLeft: m.h1.textLeft, drawer: m.drawer });

    check(`${w}px 7 个分区标签同排、等宽、等高 64px`,
      m.tabs.length === 7 && oneRow(m.tabs) && eqWithin(m.tabs.map(t => t.w), 2) &&
      m.tabs.every(t => t.h === 64) && m.tabs.every(t => t.x >= m.container.x - 1 && t.right <= m.container.right + 1),
      { w: m.tabs.map(t => t.w), y: m.tabs.map(t => t.y), h: m.tabs.map(t => t.h) });

    check(`${w}px 统计卡与内容列同宽左对齐（不再是 640 孤岛）`,
      m.stats.w === m.container.w && Math.abs(m.stats.x - m.container.x) <= 1,
      { stats: m.stats, container: m.container });

    check(`${w}px 7 个子模块按钮同排、等宽、位于容器内`,
      m.mods.length === 7 && oneRow(m.mods) && eqWithin(m.mods.map(t => t.w), 2) &&
      m.mods.every(t => t.x >= m.container.x - 1 && t.right <= m.container.right + 1),
      { w: m.mods.map(t => t.w), y: m.mods.map(t => t.y) });

    check(`${w}px 上传区 4 控件同排、等宽、位于容器内`,
      m.ups.length === 4 && oneRow(m.ups) && eqWithin(m.ups.map(t => t.w), 2) &&
      m.ups.every(t => t.x >= m.container.x - 1 && t.right <= m.container.right + 1),
      { w: m.ups.map(t => t.w), y: m.ups.map(t => t.y) });

    check(`${w}px 控制栏 3 列等宽（9 按钮）、筛选栏 3 列`,
      m.gridCols === 3 && m.gridBtns === 9 && eqWithin(m.gridBtnW, 2) && m.filterCols === 3,
      { gridCols: m.gridCols, btns: m.gridBtns, btnW: m.gridBtnW, filterCols: m.filterCols });

    check(`${w}px 所有区块左右边对齐容器`,
      [m.header, m.stats, m.controls, m.filter].every(b => Math.abs(b.x - m.container.x) <= 1 && Math.abs(b.right - m.container.right) <= 1),
      { c: [m.container.x, m.container.right], h: [m.header.x, m.header.right], s: [m.stats.x, m.stats.right], ctl: [m.controls.x, m.controls.right], f: [m.filter.x, m.filter.right] });

    check(`${w}px 无横向溢出、无 pageerror`,
      m.scrollW <= m.vw + 1 && errs.length === 0, { scrollW: m.scrollW, vw: m.vw, errs });
    await ctx.close();
  }

  // ---------- B：iPad 触屏（>768 → pc-mode + pc-touch）同样成立 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true });
    const p = await ctx.newPage();
    await p.goto(APP, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
    await p.setInputFiles('#fileInput', FIXTURE);
    await p.waitForFunction(() => document.querySelectorAll('.module-bar .module-btn').length >= 7, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1600);
    const okBtn = await p.$('button:has-text("知道了")');
    if (okBtn) { await okBtn.click().catch(() => {}); await p.waitForTimeout(200); }
    const m = await p.evaluate(measure);
    check('iPad 触屏 1024：pc-touch 下 7 标签同排等宽、模块 7 个同排等宽、无溢出',
      /pc-touch/.test(m.body) && m.tabs.length === 7 && oneRow(m.tabs) && eqWithin(m.tabs.map(t => t.w), 2) &&
      m.mods.length === 7 && oneRow(m.mods) && eqWithin(m.mods.map(t => t.w), 2) && m.scrollW <= m.vw + 1,
      { body: m.body, tabs: m.tabs.map(t => t.w), mods: m.mods.map(t => t.w) });
    await ctx.close();
  }

  // ---------- P：手机端保持原样（<700px 不进入新布局） ----------
  for (const w of [430, 390]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    await p.goto(APP, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
    await p.setInputFiles('#fileInput', FIXTURE);
    await p.waitForFunction(() => document.querySelectorAll('.module-bar .module-btn').length >= 7, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1600);
    const okBtn = await p.$('button:has-text("知道了")');
    if (okBtn) { await okBtn.click().catch(() => {}); await p.waitForTimeout(200); }
    const m = await p.evaluate(measure);
    const expectW = w - 24; // 统计卡/容器宽 = 视口 − 左右各 12px 边距
    const expectCardW = w - 48; // 手机状态卡再缩进一层（容器内边距 12×2）
    check(`手机 ${w}px 保持原布局：标题 56px、状态卡上下堆叠宽 ${expectCardW}、标签高 84、统计卡宽 ${expectW}`,
      m.h1.fs === '56px' && m.ppCards.length === 2 && m.ppCards[1].y > m.ppCards[0].bottom &&
      m.ppCards.every(c => c.w === expectCardW) && m.tabs.every(t => t.h === 84) &&
      m.stats.w === expectW && m.stats.x === 12 && m.scrollW <= w + 1,
      { h1: m.h1.fs, cards: m.ppCards, tabsH: m.tabs.map(t => t.h), stats: m.stats });
    await ctx.close();
  }

  await browser.close();
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  process.exit(fails === 0 ? 0 : 1);
})();
