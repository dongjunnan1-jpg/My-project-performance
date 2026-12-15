/**
 * 回归：侧栏「计时统计」紧凑单行布局（2026-12-16 用户要求）
 *
 * 用户报障/要求：总用时、平均的时间内容不允许换行，必须同一行；尽量减少面积，当前高度太高。
 * 根因：forceFixSidebar() 的通用卡片循环把计时统计卡及内部三格都当卡片（12px 14px 内边距 + 边框），
 *   每格又只有 ~70px 宽、16px 粗体「19分44秒」被迫换成两行；RESET 独占一整行 32px 高。
 * 期望：
 *   - 卡片整体高度 <= 80px（原 ~200px）；
 *   - 标题与 RESET 同一行（RESET 小按钮，不再通栏占一行）；
 *   - 三格无独立边框、同排三列，时间/平均/已答都只占 1 行、不换行；
 *   - 320 窄视口下极端文本「123分45秒」仍单行且不被截断；
 *   - 不改动计时口径（本轮只改布局）。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/sidebar-timer-compact.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runCase(label, w, h) {
  console.log('\n[' + label + ']');
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    try { localStorage.setItem('qz_timer_data', JSON.stringify({ answered: 2, totalSec: 19 * 60 + 44, startedAt: Date.now(), questionStart: 0 })); } catch (e) {}
  });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(3200);
  await p.evaluate(() => { if (typeof forceFixSidebar === 'function') forceFixSidebar(); openSidebar(); });
  await sleep(600);

  const r = await p.evaluate(() => {
    const card = document.getElementById('sidebarTimerCard');
    const head = card.querySelector('.sidebar-timer-head');
    const grid = card.querySelector('.sidebar-timer-grid');
    const reset = document.getElementById('sidebarResetTimer');
    const title = head.querySelector('.module-title');
    const valIds = ['sidebarAnswered', 'sidebarTotalTime', 'sidebarAvgTime'];
    const lines = e => { const rg = document.createRange(); rg.selectNodeContents(e); return rg.getClientRects().length; };
    const box = e => { const x = e.getBoundingClientRect(); return { w: +x.width.toFixed(1), h: +x.height.toFixed(1), x: +x.x.toFixed(1), y: +x.y.toFixed(1) }; };
    const vals = {};
    valIds.forEach(id => {
      const el = document.getElementById(id);
      const cs = getComputedStyle(el);
      const rg = document.createRange(); rg.selectNodeContents(el);
      vals[id] = {
        text: el.textContent, lines: lines(el), ws: cs.whiteSpace, fs: cs.fontSize,
        textW: +rg.getBoundingClientRect().width.toFixed(1), boxW: +el.getBoundingClientRect().width.toFixed(1),
        boxH: +el.getBoundingClientRect().height.toFixed(1),
      };
    });
    const cells = [...grid.children].map(c => ({ ...box(c), border: getComputedStyle(c).borderTopWidth, pad: getComputedStyle(c).padding }));
    const before = { cardH: +card.getBoundingClientRect().height.toFixed(1), titleY: box(title).y, resetY: box(reset).y, reset: box(reset), resetRight: box(reset).x + box(reset).w, cardRight: box(card).x + box(card).w };
    // 极端文本压测：123分45秒
    const oldT = document.getElementById('sidebarTotalTime').textContent;
    const oldA = document.getElementById('sidebarAvgTime').textContent;
    document.getElementById('sidebarTotalTime').textContent = '123分45秒';
    document.getElementById('sidebarAvgTime').textContent = '123分45秒';
    const extEls = ['sidebarTotalTime', 'sidebarAvgTime'].map(id => {
      const el = document.getElementById(id);
      const rg = document.createRange(); rg.selectNodeContents(el);
      return { id, lines: lines(el), textW: +rg.getBoundingClientRect().width.toFixed(1), boxW: +el.getBoundingClientRect().width.toFixed(1) };
    });
    document.getElementById('sidebarTotalTime').textContent = oldT;
    document.getElementById('sidebarAvgTime').textContent = oldA;
    return {
      cardH: before.cardH, headH: box(head).h, gridH: box(grid).h, gridW: box(grid).w,
      titleSameRow: Math.abs(before.titleY - before.resetY) <= 4,
      resetSmall: before.reset.h <= 22 && before.reset.w < box(card).w * 0.35 && before.resetRight <= before.cardRight,
      resetH: before.reset.h, resetW: before.reset.w,
      cells, vals, extEls,
      cardBg: getComputedStyle(card).backgroundColor, cellBg: cells.map(c => getComputedStyle(grid.children[0]).backgroundColor),
      overlayCardApplied: getComputedStyle(grid.children[0]).paddingTop !== '12px',
    };
  });

  check('① 卡片整体紧凑（高度 ≤ 80px，原 ~200px）', r.cardH <= 80 && r.headH <= 24 && r.gridH <= 34, 'card=' + r.cardH + ' head=' + r.headH + ' grid=' + r.gridH);
  check('② 标题与 RESET 同一行，RESET 为小按钮不独占一行', r.titleSameRow && r.resetSmall, 'sameRow=' + r.titleSameRow + ' reset=' + r.resetW + '×' + r.resetH);
  check('③ 三格同排等距，无独立卡片边框/内边距', r.cells.length === 3 && r.cells.every(c => c.border === '0px') && r.cells.every(c => parseFloat(c.pad) === 0) && r.cells.every(c => c.y === r.cells[0].y), JSON.stringify(r.cells.map(c => [c.w, c.h, c.border, c.pad])));
  check('④ 总用时仍显示 19分44秒 且仅 1 行、nowrap', r.vals.sidebarTotalTime.text === '19分44秒' && r.vals.sidebarTotalTime.lines === 1 && r.vals.sidebarTotalTime.ws === 'nowrap' && r.vals.sidebarTotalTime.boxH <= 18, JSON.stringify(r.vals.sidebarTotalTime));
  check('⑤ 平均 9分52秒 仅 1 行、nowrap', r.vals.sidebarAvgTime.text === '9分52秒' && r.vals.sidebarAvgTime.lines === 1 && r.vals.sidebarAvgTime.ws === 'nowrap', JSON.stringify(r.vals.sidebarAvgTime));
  check('⑥ 已答 2 仅 1 行、字号与时间同规格', r.vals.sidebarAnswered.text === '2' && r.vals.sidebarAnswered.lines === 1 && r.vals.sidebarAnswered.fs === r.vals.sidebarTotalTime.fs, r.vals.sidebarAnswered.fs);
  check('⑦ 极端文本「123分45秒」窄屏下仍单行且完整显示（不截断）', r.extEls.every(e => e.lines === 1 && e.textW <= e.boxW + 0.5), JSON.stringify(r.extEls.map(e => [e.textW, e.boxW, e.lines])));
  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  await b.close();
}

(async () => {
  await runCase('Chrome 430×932（手机侧栏）', 430, 932);
  await runCase('Chrome 390×844', 390, 844);
  await runCase('Chrome 320×700（窄屏）', 320, 700);
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
