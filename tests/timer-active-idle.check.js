/**
 * 回归：计时统计「活跃计时」（方案 A，2026-12-16 用户确认）
 *
 * 旧问题：recordAnswerTiming 只按「两次答题间隔」累加，锁屏/切后台/看别处/发呆时间都算进总用时
 *   （<1h 全额计、>1h 归零），且不看页面是否可见、是否在看题。
 * 新规则：1 秒心跳，仅当「页面在前台可见 + 有题卡在视口内 + 未开侧栏/工具全屏/浮层
 *   + 最近 60 秒内有操作」才累计 1 秒；单题上限 300 秒（可配置 window.TIMER_QUESTION_CAP_SEC 测试）。
 *   切后台/开侧栏/无题在屏/空闲超时自动暂停；操作后恢复；答题只加已答数，不再补记间隔。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/timer-active-idle.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}
function buildFixture() {
  const q = n => ({
    id: 'timer-q-' + n,
    content: '<p>活跃计时测试题 ' + n + '：下列说法正确的是？' + '本题用于模拟真实题卡的纵向长度，确保切题滚动后上一题完全离开视口，便于验证单题封顶与切题重置。'.repeat(6) + '</p>',
    options: ['选项 A 内容 ' + n, '选项 B 内容 ' + n, '选项 C 内容 ' + n, '选项 D 内容 ' + n],
    answer: 'A',
    analysis: '解析 ' + n,
    source: '活跃计时测试第 ' + n + ' 题',
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-active-'));
  const file = path.join(dir, '行测_活跃计时.json');
  fs.writeFileSync(file, JSON.stringify({ questions: [q(1), q(2)] }));
  return file;
}
const readState = () => {
  const td = (typeof timerData === 'object' && timerData) ? timerData : {};
  const elTotal = document.getElementById('sidebarTotalTime');
  return {
    answered: td.answered || 0,
    totalSec: td.totalSec || 0,
    stored: (() => { try { return JSON.parse(localStorage.getItem('qz_timer_data') || '{}'); } catch (e) { return {}; } })(),
    totalText: elTotal ? elTotal.textContent : null,
    qKey: window._timerActiveKey || null,
    qSec: window._timerActiveQSec || 0,
  };
};

(async () => {
  const file = buildFixture();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  await page.addInitScript(() => {
    // 旧数据：answered=2, totalSec=1184（19分44秒），旧版 questionStart 残留一个很大的值
    try { localStorage.setItem('qz_timer_data', JSON.stringify({ answered: 2, totalSec: 1184, startedAt: Date.now() - 5000000, questionStart: Date.now() - 300000 })); } catch (e) {}
  });
  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1200);
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const n = await page.evaluate(() => { try { return getZoneQuestions('gk', '__all__').length; } catch (e) { return 0; } });
    if (n >= 2) break;
  }
  await page.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // 1) 旧数据保留：历史 totalSec 不清零，界面能显示分钟值
  let s = await page.evaluate(readState);
  check('① 旧版本累计 totalSec 保留（≥1184）且已答=2', s.totalSec >= 1184 && s.totalSec <= 1190 && s.answered === 2, JSON.stringify(s));
  check('② 旧 questionStart 残留不再触发巨额补记（无 >1h 归零也不加间隔）', s.totalSec < 1200, s.totalSec);

  // 2) 题目在屏 + 页面可见 + 刚加载（60s 内）→ 每秒累计
  const t0 = s.totalSec;
  await sleep(3300);
  s = await page.evaluate(readState);
  const grown = s.totalSec - t0;
  check('③ 题卡在屏：活跃心跳每秒累加（3.3s 增长 2~4 秒）', grown >= 2 && grown <= 4, 'grown=' + grown + ' from ' + t0 + ' to ' + s.totalSec);
  check('④ 心跳同步写入 localStorage', s.stored.totalSec === s.totalSec && s.stored.totalSec >= 1184, 'stored=' + s.stored.totalSec + ' mem=' + s.totalSec);
  check('⑤ 侧栏总用时显示同步更新', /分|秒/.test(s.totalText || ''), s.totalText);

  // 3) 空闲超时（>60s 无操作）→ 自动暂停
  await page.evaluate(() => { const real = Date.now; window.__realNow = real; Date.now = () => real() + 120000; });
  await sleep(300); // 让下一次 tick 先感知空闲
  let a = await page.evaluate(readState);
  await sleep(2200);
  let b = await page.evaluate(readState);
  check('⑥ 空闲超过 60 秒自动暂停（不再涨）', b.totalSec === a.totalSec, a.totalSec + ' → ' + b.totalSec);
  // 操作（pointerdown）后恢复
  await page.evaluate(() => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await sleep(2300);
  let c = await page.evaluate(readState);
  check('⑦ 触碰后恢复计时（+≥1 秒）', c.totalSec >= b.totalSec + 1, b.totalSec + ' → ' + c.totalSec);
  await page.evaluate(() => { Date.now = window.__realNow; document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await sleep(400);

  // 3b) 页面不可见（切后台/锁屏）→ 暂停；回到前台并操作 → 恢复
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); });
  await sleep(300);
  let v1 = await page.evaluate(readState);
  await sleep(2200);
  let v2 = await page.evaluate(readState);
  check('⑦b 页面隐藏（切后台/锁屏）自动暂停', v2.totalSec === v1.totalSec, v1.totalSec + ' → ' + v2.totalSec);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await sleep(2200);
  let v3 = await page.evaluate(readState);
  check('⑦c 回到前台并操作后恢复', v3.totalSec >= v2.totalSec + 1, v2.totalSec + ' → ' + v3.totalSec);

  // 4) 打开侧栏 → 暂停；关闭 + 操作 → 恢复
  await page.evaluate(() => openSidebar());
  await sleep(300);
  let d1 = await page.evaluate(readState);
  await sleep(2200);
  let d2 = await page.evaluate(readState);
  check('⑧ 打开侧栏（非做题界面）自动暂停', d2.totalSec === d1.totalSec, d1.totalSec + ' → ' + d2.totalSec);
  await page.evaluate(() => { closeSidebar(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await sleep(2200);
  let d3 = await page.evaluate(readState);
  check('⑨ 关闭侧栏并操作后恢复', d3.totalSec >= d2.totalSec + 1, d2.totalSec + ' → ' + d3.totalSec);

  // 5) 进入无题目界面（工具页等没有 .question）→ 暂停
  await page.evaluate(() => { window.__savedContent = document.getElementById('content').innerHTML; document.getElementById('content').innerHTML = '<div class="tool-panel">工具页没有题目</div>'; document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  await sleep(300);
  let e1 = await page.evaluate(readState);
  await sleep(2200);
  let e2 = await page.evaluate(readState);
  check('⑩ 无题卡在屏（工具页/离开题目）自动暂停', e2.totalSec === e1.totalSec, e1.totalSec + ' → ' + e2.totalSec);

  // 6) 答题只加已答数，不再补记「两次答题间隔」
  await page.evaluate(() => { window.recordAnswerTiming(); });
  await sleep(200);
  await page.evaluate(() => { const real = Date.now; window.__oldReal = real; Date.now = () => real() + 7200000; window.recordAnswerTiming(); Date.now = window.__oldReal; });
  await sleep(250);
  let f = await page.evaluate(readState);
  check('⑪ 答题只加已答数（2→4），总用时不被间隔补记（仍等于暂停时的值）', f.answered === 4 && f.totalSec === e2.totalSec, JSON.stringify({ answered: f.answered, totalSec: f.totalSec, pausedAt: e2.totalSec }));

  // 7) 单题封顶（测试用 cap=2 秒）与切题重置
  await page.evaluate(() => {
    document.getElementById('content').innerHTML = window.__savedContent;
    window.TIMER_QUESTION_CAP_SEC = 2;
    if (typeof timerResetActivity === 'function') timerResetActivity();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  });
  await sleep(350);
  let g0 = await page.evaluate(readState);
  await sleep(4200);
  let g1 = await page.evaluate(readState);
  check('⑫ 单题达到上限后停止累计（cap=2s，4.2s 最多 +3）', g1.totalSec - g0.totalSec <= 3 && g1.qSec <= 2, 'grown=' + (g1.totalSec - g0.totalSec) + ' qSec=' + g1.qSec);
  // 切到第二题（滚动到第一题下方，让第二题成为可视主体）
  await page.evaluate(() => {
    const qs = document.querySelectorAll('#content .question');
    if (qs[1]) qs[1].scrollIntoView({ block: 'start' });
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  });
  await sleep(3600);
  let g2 = await page.evaluate(readState);
  check('⑬ 切到下一题后重新计数（新题 key 不同，qSec 重置）', g2.qKey !== g1.qKey && g2.totalSec > g1.totalSec, JSON.stringify({ keyOld: g1.qKey, keyNew: g2.qKey, grown: g2.totalSec - g1.totalSec }));

  // 8) RESET 按钮清零
  await page.evaluate(() => { window.TIMER_QUESTION_CAP_SEC = 300; openSidebar(); });
  await sleep(400);
  await page.click('#sidebarResetTimer');
  await sleep(400);
  await page.click('#confirmYes');
  await sleep(500);
  let h = await page.evaluate(readState);
  check('⑭ RESET 清零：已答 0、总用时 0', h.answered === 0 && h.totalSec === 0, JSON.stringify({ answered: h.answered, totalSec: h.totalSec }));
  const texts = await page.evaluate(() => ({ a: document.getElementById('sidebarAnswered').textContent, t: document.getElementById('sidebarTotalTime').textContent, g: document.getElementById('sidebarAvgTime').textContent }));
  check('⑮ RESET 后界面数字同步归零', texts.a === '0' && texts.t === '0秒' && texts.g === '0秒', JSON.stringify(texts));
  check('⑯ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await browser.close();
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
