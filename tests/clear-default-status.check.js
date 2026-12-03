/* 验证 [FEATURE 2026-12-03]「清除筛选」默认落点（行内勾选版）
   形态要求（用户 2026-12-03 第二次反馈）：
     · 「设为默认」不能是下拉里独立的一项；
     · 勾选框要内嵌在「只显示未做」这一行右侧，同一行、可勾选。
   行为要求：
     1) 勾上 → 之后「清除筛选」不回到全部状态，而是只显示未做
     2) 取消勾选 → 恢复原行为（清除后回到全部状态）
     3) 勾选只是设置动作：不改变当前筛选、不重绘题目、面板保持打开
     4) 刷新页面后勾选状态仍在
   夹具：3 道单选题，答对 1 题 → 未做 2 / 已做 1 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}
function mkQ(i) {
  return {
    id: 'off-cd2-' + i,
    content: '第' + i + '题行内勾选测试：下列说法正确的是？唯一指纹 clear-default-inline-' + i + '。',
    options: ['甲项说法成立' + i, '乙项说法成立' + i, '丙项说法成立' + i, '丁项说法成立' + i],
    answer: 'A',
    analysis: '解析' + i
  };
}
/* 状态下拉是 pointer-events:none 的自绘面板，按坐标点才能命中 filterBar 的代理点击。
   必须先把它滚进视口：导入夹具 / 答完题后页面变长，筛选栏会被推到视口外（y>视口高），
   直接用 rect 点会打空。scrollIntoView 居中后再取坐标。 */
async function openStatusPanel(page) {
  await page.evaluate(() => {
    const s = document.getElementById('statusFilter');
    if (s) s.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  await sleep(450);
  const box = await page.evaluate(() => {
    const r = document.getElementById('statusFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height };
  });
  await page.mouse.click(box.x, box.y);
  await sleep(600);
  return box;
}
async function clickInlineCheck(page) {
  return await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (!panel) return { ok: false, why: 'panel missing' };
    const rows = Array.from(panel.querySelectorAll('.qf-opt'));
    const row = rows.find(r => r.textContent.indexOf('只显示未做') >= 0);
    if (!row) return { ok: false, why: 'row missing' };
    const ck = row.querySelector('.qf-def-ck');
    if (!ck) return { ok: false, why: 'checkbox missing' };
    ck.click();
    return { ok: true };
  });
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cd2-'));
  const fixture = path.join(tmp, '行测清除默认行内测试_3题.json');
  fs.writeFileSync(fixture, JSON.stringify({ questions: [mkQ(1), mkQ(2), mkQ(3)] }, null, 2));

  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);

  await page.selectOption('#zoneSelect', 'gk');
  await sleep(600);
  await page.setInputFiles('#fileInput', [fixture]);
  await sleep(2800);

  await page.evaluate(() => { try { localStorage.removeItem('qz_clear_status_v1'); } catch (e) {} });
  await page.evaluate(() => { clearFilters(); });
  await sleep(1000);

  console.log('\n【1】下拉里不再有独立的「设为默认」项，勾选框内嵌在「只显示未做」行');
  const noExtraOpt = await page.evaluate(() =>
    Array.from(document.getElementById('statusFilter').options).every(o => o.value !== '__clear_default__'));
  check('1.1 原生 options 里没有 __clear_default__ 动作项', noExtraOpt === true);

  const box = await openStatusPanel(page);
  const p1 = await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    const rows = Array.from(panel.querySelectorAll('.qf-opt'));
    const row = rows.find(r => r.textContent.indexOf('只显示未做') >= 0);
    const ck = row ? row.querySelector('.qf-def-ck') : null;
    return {
      panelOpen: panel.classList.contains('open'),
      rowCount: rows.length,
      labels: rows.map(r => r.querySelector('span') ? r.querySelector('span').textContent : ''),
      hasStandaloneDefault: rows.some(r => /设为默认|默认：未做/.test(r.textContent)),
      ckExists: !!ck,
      ckText: ck ? ck.textContent.trim() : '',
      ckOn: ck ? ck.classList.contains('on') : null,
      ckPressed: ck ? ck.getAttribute('aria-pressed') : null,
      rowHasCount: row ? !!row.querySelector('.qf-cnt') : false
    };
  });
  console.log('  面板=' + box.w + '×' + box.h + '，' + JSON.stringify(p1));
  check('1.2 状态面板已展开', p1.panelOpen === true);
  check('1.3 面板里没有独立的「设为默认」行', p1.hasStandaloneDefault === false, p1.labels.join(' | '));
  check('1.4 「只显示未做」行内有勾选框', p1.ckExists === true);
  check('1.5 勾选框与题数在同一行', p1.rowHasCount === true);
  check('1.6 未勾选时初始态正确', p1.ckOn === false && p1.ckPressed === 'false',
    p1.ckOn + ' / ' + p1.ckPressed);
  check('1.7 选项行数仍为 8（全部状态在头部，不占行）', p1.rowCount === 8, p1.rowCount);

  console.log('\n【2】答对 1 题，制造「未做 2 / 已做 1」');
  await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (panel) panel.classList.remove('open');
  });
  await sleep(300);
  await page.locator('#content .question.visible .option').first().click();
  await sleep(1200);
  const r2 = await page.evaluate(() => {
    clearFilters();
    const c = getStatusFacetCounts();
    return { total: getFiltered(true).length, unanswered: c.unanswered, answered: c.answered };
  });
  console.log('  ' + JSON.stringify(r2));
  check('2.1 未做 2 / 已做 1', r2.unanswered === 2 && r2.answered === 1,
    r2.unanswered + ' / ' + r2.answered);

  console.log('\n【3】点行内勾选框：只设默认，不动当前筛选');
  await openStatusPanel(page);
  const before = await page.evaluate(() => ({
    status: filterState.status,
    shown: getFiltered(true).length,
    scrollY: window.scrollY
  }));
  const clicked = await clickInlineCheck(page);
  await sleep(900);
  const r3 = await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    const rows = Array.from(panel.querySelectorAll('.qf-opt'));
    const row = rows.find(r => r.textContent.indexOf('只显示未做') >= 0);
    const ck = row ? row.querySelector('.qf-def-ck') : null;
    return {
      stored: localStorage.getItem('qz_clear_status_v1'),
      panelOpen: panel.classList.contains('open'),
      ckOn: ck ? ck.classList.contains('on') : null,
      ckPressed: ck ? ck.getAttribute('aria-pressed') : null,
      status: filterState.status,
      selectValue: document.getElementById('statusFilter').value,
      shown: getFiltered(true).length
    };
  });
  console.log('  点击=' + JSON.stringify(clicked) + ' 之后=' + JSON.stringify(r3));
  check('3.1 勾选框点击成功', clicked.ok === true, clicked.why);
  check('3.2 写入 localStorage = unanswered', r3.stored === 'unanswered', r3.stored);
  check('3.3 勾选框变为选中态', r3.ckOn === true && r3.ckPressed === 'true',
    r3.ckOn + ' / ' + r3.ckPressed);
  check('3.4 面板保持打开', r3.panelOpen === true);
  check('3.5 当前筛选没被改动（仍是 all）', r3.status === 'all' && r3.selectValue === 'all',
    r3.status + ' / ' + r3.selectValue);
  check('3.6 题目列表没被重绘过滤（仍 3 题）', r3.shown === 3 && before.shown === 3,
    before.shown + ' → ' + r3.shown);

  console.log('\n【4】点「清除筛选」落回只显示未做');
  await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (panel) panel.classList.remove('open');
  });
  await page.evaluate(() => clearFilters());
  await sleep(1100);
  const r4 = await page.evaluate(() => ({
    status: filterState.status,
    selectValue: document.getElementById('statusFilter').value,
    shown: getFiltered(true).length,
    search: filterState.search,
    module: filterState.module
  }));
  console.log('  ' + JSON.stringify(r4));
  check('4.1 清除筛选后状态为 unanswered', r4.status === 'unanswered', r4.status);
  check('4.2 下拉与状态一致', r4.selectValue === 'unanswered', r4.selectValue);
  check('4.3 只显示未做 2 题', r4.shown === 2, r4.shown);
  check('4.4 其余筛选仍被清空', r4.search === '' && r4.module === 'all',
    'search=' + r4.search + ' module=' + r4.module);

  console.log('\n【5】再勾一次取消默认，清除筛选恢复全部');
  await openStatusPanel(page);
  const ck5 = await clickInlineCheck(page);
  await sleep(900);
  const r5 = await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    const rows = Array.from(panel.querySelectorAll('.qf-opt'));
    const row = rows.find(r => r.textContent.indexOf('只显示未做') >= 0);
    const ck = row ? row.querySelector('.qf-def-ck') : null;
    return {
      stored: localStorage.getItem('qz_clear_status_v1'),
      ckOn: ck ? ck.classList.contains('on') : null,
      status: filterState.status,
      shown: getFiltered(true).length
    };
  });
  console.log('  点击=' + JSON.stringify(ck5) + ' 之后=' + JSON.stringify(r5));
  check('5.1 取消后 localStorage = all', r5.stored === 'all', r5.stored);
  check('5.2 勾选框恢复未选态', r5.ckOn === false, r5.ckOn);
  check('5.3 取消勾选不动当前筛选', r5.status === 'unanswered' && r5.shown === 2,
    r5.status + ' / ' + r5.shown);

  await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (panel) panel.classList.remove('open');
  });
  await page.evaluate(() => clearFilters());
  await sleep(1000);
  const r6 = await page.evaluate(() => ({ status: filterState.status, shown: getFiltered(true).length }));
  check('6.1 取消后清除筛选回到 all', r6.status === 'all', r6.status);
  check('6.2 回全部后显示 3 题', r6.shown === 3, r6.shown);

  console.log('\n【7】刷新页面：勾选状态持久化');
  await openStatusPanel(page);
  await clickInlineCheck(page);
  await sleep(800);
  await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (panel) panel.classList.remove('open');
  });
  await page.reload({ waitUntil: 'load' });
  await sleep(2200);
  await page.evaluate(() => switchZone('gk'));
  await sleep(1200);
  await openStatusPanel(page);
  const r7 = await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    const rows = Array.from(panel.querySelectorAll('.qf-opt'));
    const row = rows.find(r => r.textContent.indexOf('只显示未做') >= 0);
    const ck = row ? row.querySelector('.qf-def-ck') : null;
    return {
      stored: localStorage.getItem('qz_clear_status_v1'),
      ckOn: ck ? ck.classList.contains('on') : null,
      ckPressed: ck ? ck.getAttribute('aria-pressed') : null
    };
  });
  console.log('  ' + JSON.stringify(r7));
  check('7.1 刷新后 localStorage 仍为 unanswered', r7.stored === 'unanswered', r7.stored);
  check('7.2 刷新后面板里勾选框仍为选中态', r7.ckOn === true && r7.ckPressed === 'true',
    r7.ckOn + ' / ' + r7.ckPressed);

  await page.evaluate(() => {
    const panel = document.getElementById('statusFilterPanel');
    if (panel) panel.classList.remove('open');
  });
  await page.evaluate(() => clearFilters());
  await sleep(1000);
  const r7b = await page.evaluate(() => ({ status: filterState.status, shown: getFiltered(true).length }));
  check('7.3 刷新后清除筛选仍落在未做', r7b.status === 'unanswered', r7b.status);
  check('7.4 刷新后未做题数为 2', r7b.shown === 2, r7b.shown);

  console.log('\n【8】无 JS 运行时错误');
  check('8.1 无 pageerror', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n========== ' + pass + ' 通过 / ' + fail + ' 失败 ==========');
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
