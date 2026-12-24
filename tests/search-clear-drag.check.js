/**
 * 回归：搜索框「清除」按钮 + 搜索浮动导航改小/可拖动 —— 2026-11-26
 *
 * 用户诉求：
 *   ① 搜索框旁边增加清除搜索内容的功能；
 *   ② 右侧搜索浮动导航（↑ / 1 / 38 / ↓）优化布局、改小一点、可移动。
 *
 * 断言：
 *   A 清除按钮：空值隐藏；输入后出现；落在框内右侧、不压文字；点击后清空并退出搜索态
 *   B 浮动导航尺寸：手机 32px / 桌面 28px 按钮，整块宽度 ≤ 46px
 *   C 拖动：位移超阈值才拖；拖后 is-pinned + localStorage 记忆；拖完不误触发匹配跳转；
 *     拖动之后「下一个」按钮仍然可点（pointer capture 不能吃点击）
 *   D 刷新后位置保留；双击计数复位回右侧并清掉记忆
 *   E 全程无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/search-clear-drag.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'search-clear-drag-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, timeout = 8000, interval = 150) {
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
  const out = src.questions.slice(0, 6);
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_搜索清除测试.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_搜索清除测试', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.evaluate(() => switchZone('gk'));
  await sleep(500);
  await p.setInputFiles('#fileInput', [fixture]);
  await waitFor(() => p.evaluate(() => getZoneQuestions('gk', '__all__').length >= 6), 20000);
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);
  await p.evaluate(() => { try { localStorage.removeItem('qz_search_float_pos_v1'); } catch (e) {} });

  /* ---------------- A 清除按钮 ---------------- */
  const init = await p.evaluate(() => {
    const btn = document.getElementById('searchClearBtn');
    const box = document.getElementById('searchBox');
    return {
      exists: !!btn,
      btnDisplay: getComputedStyle(btn).display,
      paddingRight: parseFloat(getComputedStyle(box).paddingRight)
    };
  });
  check('A1 清除按钮存在', init.exists === true);
  check('A2 空值时按钮隐藏', init.btnDisplay === 'none', init.btnDisplay);
  check('A3 输入框右侧留出按钮位置（padding-right ≥ 30px）', init.paddingRight >= 30, init.paddingRight + 'px');

  await p.click('#searchBox');
  await p.keyboard.type('年', { delay: 40 });
  await p.click('#searchBtn');
  const gotMatch = await waitFor(() => p.evaluate(() => (typeof searchMatches !== 'undefined') && searchMatches.length > 0));
  check('A4 搜索生效（有匹配项）', gotMatch);

  const typed = await p.evaluate(() => {
    const btn = document.getElementById('searchClearBtn');
    const box = document.getElementById('searchBox');
    const br = btn.getBoundingClientRect(), xr = box.getBoundingClientRect();
    return {
      display: getComputedStyle(btn).display,
      inBox: br.left >= xr.left && br.right <= xr.right && br.top >= xr.top && br.bottom <= xr.bottom,
      gapRight: Math.round(xr.right - br.right),
      search: filterState.search
    };
  });
  check('A5 有内容后按钮出现', typed.display !== 'none', typed.display);
  check('A6 按钮完整落在输入框内（右侧留 4-16px）',
    typed.inBox === true && typed.gapRight >= 4 && typed.gapRight <= 16, '右距 ' + typed.gapRight + 'px');
  check('A7 filterState.search 已写入', typed.search === '年', typed.search);

  /* ---------------- B 浮动导航尺寸（手机） ---------------- */
  const navMobile = await p.evaluate(() => {
    const nav = document.getElementById('searchFloatNav');
    const btn = document.getElementById('searchFloatPrev');
    const r = nav.getBoundingClientRect(), br = btn.getBoundingClientRect();
    return {
      display: getComputedStyle(nav).display,
      navW: Math.round(r.width), navH: Math.round(r.height),
      btnW: Math.round(br.width), btnH: Math.round(br.height),
      right: Math.round(window.innerWidth - r.right),
      pinned: nav.classList.contains('is-pinned')
    };
  });
  console.log('  手机端导航：' + JSON.stringify(navMobile));
  check('B1 有匹配时浮动导航显示', navMobile.display === 'flex', navMobile.display);
  check('B2 手机按钮 32px（原 44px）', navMobile.btnW === 32 && navMobile.btnH === 32,
    navMobile.btnW + '×' + navMobile.btnH);
  check('B3 整块宽度 ≤ 46px', navMobile.navW <= 46, navMobile.navW + 'px');
  check('B4 未拖动时贴右侧、未加 is-pinned', navMobile.right <= 12 && navMobile.pinned === false,
    '右距 ' + navMobile.right + ' / pinned=' + navMobile.pinned);

  /* ---------------- C 拖动 ---------------- */
  const before = await p.evaluate(() => {
    const nav = document.getElementById('searchFloatNav');
    const r = nav.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top),
      counter: document.getElementById('searchFloatCounter').textContent };
  });
  const grab = { x: before.left + 18, y: before.top + 12 };
  await p.mouse.move(grab.x, grab.y);
  await p.mouse.down();
  await p.mouse.move(grab.x - 60, grab.y + 40, { steps: 8 });
  await p.mouse.move(grab.x - 140, grab.y + 90, { steps: 8 });
  await p.mouse.up();
  await sleep(600);

  const after = await p.evaluate(() => {
    const nav = document.getElementById('searchFloatNav');
    const r = nav.getBoundingClientRect();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('qz_search_float_pos_v1') || 'null'); } catch (e) {}
    return { left: Math.round(r.left), top: Math.round(r.top),
      pinned: nav.classList.contains('is-pinned'),
      dragging: nav.classList.contains('dragging'),
      saved, counter: document.getElementById('searchFloatCounter').textContent };
  });
  console.log('  拖动后：' + JSON.stringify(after));
  check('C1 拖动后面板左移 -140 / 下移 +90（±10）',
    Math.abs((after.left - before.left) + 140) <= 10 && Math.abs((after.top - before.top) - 90) <= 10,
    (after.left - before.left) + ', ' + (after.top - before.top));
  check('C2 拖动后进入 is-pinned 定位', after.pinned === true);
  check('C3 松手后去掉 dragging 态', after.dragging === false);
  check('C4 落点写入 localStorage', !!after.saved && Math.abs(after.saved.left - after.left) <= 2,
    JSON.stringify(after.saved));
  check('C5 拖动没有误触发上一个/下一个（计数不变）', after.counter === before.counter,
    before.counter + ' → ' + after.counter);

  /* 拖动之后按钮仍可点：pointer capture 不能把 click 吃掉 */
  const cntBefore = await p.evaluate(() => document.getElementById('searchFloatCounter').textContent);
  await p.locator('#searchFloatNext').click();
  const jumped = await waitFor(() => p.evaluate(c => document.getElementById('searchFloatCounter').textContent !== c, cntBefore));
  const cntAfterStep = await p.evaluate(() => document.getElementById('searchFloatCounter').textContent);
  check('C6 拖动后点「下一个」仍然有效', jumped, cntBefore + ' → ' + cntAfterStep);
  await p.locator('#searchFloatPrev').click();
  await sleep(400);
  const back = await p.evaluate(() => document.getElementById('searchFloatCounter').textContent);
  check('C7 点「上一个」回到原匹配项', back === cntBefore, back);

  /* ---------------- B2 桌面尺寸 ---------------- */
  await p.setViewportSize({ width: 1280, height: 900 });
  await sleep(600);
  const desktop = await p.evaluate(() => {
    const btn = document.getElementById('searchFloatPrev');
    const br = btn.getBoundingClientRect();
    const nav = document.getElementById('searchFloatNav');
    const r = nav.getBoundingClientRect();
    return { w: Math.round(br.width), h: Math.round(br.height),
      display: getComputedStyle(nav).display,
      inViewport: r.right <= window.innerWidth && r.bottom <= window.innerHeight };
  });
  check('B5 桌面端按钮 28px', desktop.w === 28 && desktop.h === 28, desktop.w + '×' + desktop.h);
  check('B6 窗口变宽后仍在视口内（不跑到屏幕外）', desktop.inViewport === true);
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(500);

  /* ---------------- 清除按钮真的退出搜索态 ---------------- */
  await p.locator('#searchClearBtn').click();
  await sleep(700);
  const afterClear = await p.evaluate(() => ({
    val: document.getElementById('searchBox').value,
    search: filterState.search,
    matches: (typeof searchMatches !== 'undefined' ? searchMatches.length : 0),
    btnDisplay: getComputedStyle(document.getElementById('searchClearBtn')).display,
    navDisplay: getComputedStyle(document.getElementById('searchFloatNav')).display,
    topNav: getComputedStyle(document.getElementById('searchNav')).display,
    marks: document.querySelectorAll('#content mark.search-highlight').length,
    focused: document.activeElement === document.getElementById('searchBox')
  }));
  console.log('  清除后：' + JSON.stringify(afterClear));
  check('A8 点击清除后输入框为空', afterClear.val === '');
  check('A9 filterState.search 已清空', afterClear.search === '');
  check('A10 高亮已清除', afterClear.marks === 0, afterClear.marks);
  check('A11 顶部计数与浮动导航都隐藏',
    afterClear.navDisplay === 'none' && afterClear.topNav === 'none',
    afterClear.navDisplay + ' / ' + afterClear.topNav);
  check('A12 清除按钮自己隐藏', afterClear.btnDisplay === 'none', afterClear.btnDisplay);
  check('A13 焦点回到搜索框，便于继续输入', afterClear.focused === true);

  /* ---------------- D 刷新后位置保留 ---------------- */
  const savedBefore = await p.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('qz_search_float_pos_v1') || 'null'); } catch (e) { return null; }
  });
  await p.reload({ waitUntil: 'load' });
  await sleep(1600);
  await p.evaluate(() => switchZone('gk'));
  await sleep(900);
  const afterReload = await p.evaluate(() => ({
    navDisplay: getComputedStyle(document.getElementById('searchFloatNav')).display,
    search: filterState.search
  }));
  check('D1 刷新后未搜索时导航隐藏（不打扰阅读）', afterReload.navDisplay === 'none',
    afterReload.navDisplay + ' / search=' + JSON.stringify(afterReload.search));

  await p.click('#searchBox');
  await p.keyboard.type('年', { delay: 40 });
  await p.click('#searchBtn');
  const navBack = await waitFor(() => p.evaluate(() => getComputedStyle(document.getElementById('searchFloatNav')).display === 'flex'));
  const restored = await p.evaluate(() => {
    const nav = document.getElementById('searchFloatNav');
    const r = nav.getBoundingClientRect();
    return { display: getComputedStyle(nav).display, pinned: nav.classList.contains('is-pinned'),
      left: Math.round(r.left), top: Math.round(r.top) };
  });
  console.log('  刷新后：' + JSON.stringify(restored) + ' saved=' + JSON.stringify(savedBefore));
  check('D2 刷新后搜索时导航重新出现', navBack === true, restored.display);
  check('D3 刷新后回到记住的位置（±2px）',
    restored.pinned === true && !!savedBefore &&
    Math.abs(restored.left - savedBefore.left) <= 2 && Math.abs(restored.top - savedBefore.top) <= 2,
    restored.left + ',' + restored.top + ' vs ' + JSON.stringify(savedBefore));

  /* 双击计数复位 */
  const cpos = await p.evaluate(() => {
    const r = document.getElementById('searchFloatCounter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.dblclick(cpos.x, cpos.y);
  await sleep(500);
  const reset = await p.evaluate(() => {
    const nav = document.getElementById('searchFloatNav');
    const r = nav.getBoundingClientRect();
    let saved = null;
    try { saved = localStorage.getItem('qz_search_float_pos_v1'); } catch (e) {}
    return { pinned: nav.classList.contains('is-pinned'),
      right: Math.round(window.innerWidth - r.right), saved };
  });
  console.log('  复位后：' + JSON.stringify(reset));
  check('D4 双击计数复位：去掉 is-pinned', reset.pinned === false);
  check('D5 双击计数复位：回到右侧（右距 ≤ 12px）', reset.right <= 12, reset.right);
  check('D6 双击计数复位：清掉 localStorage 记忆', !reset.saved, String(reset.saved));

  /* ---------------- E 无报错 ---------------- */
  check('E1 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await p.locator('#controls').screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-搜索清除与浮动导航.png') });
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-搜索清除与浮动导航-整屏.png') });

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
