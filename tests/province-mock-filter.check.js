/*
 * 回归：地区筛选里的「模考」聚合项
 *
 * 背景：公基分区把模考册与真题册放在同一分区（`公基_模考_…` + 6 个真题册），
 * 2026-12-04 在地区筛选里加了「模考」聚合项，用于单独筛出模考册里的题。
 *
 * 口径（易被后续改版破坏，故逐条锁死）：
 *   ① 判定是**文件级**：文件名含「模考」的文件里的全部题；不按 source 判断
 *      （该模考册 4582 题里只有 4578 题 source 写了「模考」，按 source 会漏题）。
 *   ② 只有「模考册与非模考册并存」的分区才出现该项：
 *      - 只有模考册 → 不出现（否则等于全量、点了没变化）；
 *      - 没有模考册 → 不出现（否则恒为 0 题）。
 *   ③ 计数与列表一致：面板里的 (N题) 等于选中后列表的题数。
 *   ④ 不影响其他分区与其他聚合项（gk 不应出现「模考」）。
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function mkQs(tag, n) {
  return Array.from({ length: n }, (_, i) => ({
    id: 'off-mk-' + tag + '-' + i,
    content: '模考筛选测试 ' + tag + ' 第' + (i + 1) + '题：下列说法正确的是？唯一标识 mk-' + tag + '-' + i + '。',
    options: ['甲' + tag + i, '乙' + tag + i, '丙' + tag + i, '丁' + tag + i],
    answer: 'A',
    analysis: '解析 ' + tag + '-' + i,
    source: tag === 'mock'
      ? '2024年三支一扶《公共基础知识》模考大赛（第一季）第' + (i + 1) + '题'
      : '2023年山东省事业单位招聘考试《公共基础知识》第' + (i + 1) + '题'
  }));
}

/* 地区下拉是 pointer-events:none 的自绘面板，只能按坐标点 #provinceFilter 触发 */
async function openProvincePanel(page) {
  await page.evaluate(() => {
    const el = document.getElementById('provinceFilter');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await sleep(500);
  const b = await page.evaluate(() => {
    const r = document.getElementById('provinceFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await page.mouse.click(b.x, b.y);
  await sleep(700);
}
async function closePanels(page) {
  await page.evaluate(() => { try { window.qfCloseAllPanels(); } catch (e) {} });
  await sleep(300);
}
async function panelState(page) {
  return page.evaluate(() => {
    const panel = document.getElementById('qpPanel');
    const rows = Array.from(document.querySelectorAll('#qpPanel .qf-opt'));
    const hit = rows.find(r => r.getAttribute('data-v') === '模考');
    const cnt = hit ? hit.querySelector('.qf-cnt') : null;
    return {
      open: !!panel && panel.classList.contains('open'),
      optionCount: rows.length,
      hasMock: !!hit,
      mockLabel: hit ? (hit.querySelector('span') || {}).textContent : '',
      mockCount: cnt ? cnt.textContent.trim() : '',
      values: rows.map(r => r.getAttribute('data-v'))
    };
  });
}
async function tapMock(page) {
  await page.evaluate(() => {
    const r = Array.from(document.querySelectorAll('#qpPanel .qf-opt')).find(x => x.getAttribute('data-v') === '模考');
    if (r) r.click();
  });
  await sleep(1400);
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const fMock = path.join(tmp, '公基_模考_测试_6题.json');
  const fReal = path.join(tmp, '公基_真题_测试_4题.json');
  const fGk = path.join(tmp, '行测_资料分析_测试_4题.json');
  fs.writeFileSync(fMock, JSON.stringify({ questions: mkQs('mock', 6) }));
  fs.writeFileSync(fReal, JSON.stringify({ questions: mkQs('real', 4) }));
  fs.writeFileSync(fGk, JSON.stringify({
    questions: [1, 2, 3, 4].map(i => ({
      id: 'off-gkp-' + i,
      content: '行测对照第' + i + '题：下列说法正确的是？gkp-' + i + '。',
      options: ['甲', '乙', '丙', '丁'],
      answer: 'A',
      analysis: '解析'
    }))
  }));

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1800);
  /* 注意：#zoneSelect 是「导入目标分区」，显式选具体分区会强制所有导入文件都进那个分区
     （handleFiles 里的 zoneExplicit）。夹具跨分区，因此必须保持 auto，让文件名决定归属；
     视图切换用 switchZone()，不要靠 zoneSelect。 */
  await page.selectOption('#zoneSelect', 'auto');
  await sleep(400);

  /* ---------- 阶段 1：只有模考册 → 不应出现「模考」 ---------- */
  await page.setInputFiles('#fileInput', [fMock]);
  await sleep(3500);
  await page.evaluate(() => switchZone('gj'));
  await sleep(1200);
  const zoneOk = await page.evaluate(() => ({
    zone: activeZone,
    files: (index.gj || []).map(m => m.fileName),
    qs: getZoneQuestions('gj', '__all__').length
  }));
  check('阶段1 前置：模考文件落在 gj 分区', zoneOk.zone === 'gj' && zoneOk.files.length === 1, JSON.stringify(zoneOk));

  await openProvincePanel(page);
  const s1 = await panelState(page);
  check('阶段1 面板已打开', s1.open === true);
  check('阶段1 只有模考册时不出现「模考」项（否则等于全量）', s1.hasMock === false,
    JSON.stringify(s1.values));

  /* ---------- 阶段 2：加入真题册 → 出现「模考 (6题)」 ---------- */
  await closePanels(page);
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await sleep(300);
  await page.setInputFiles('#fileInput', [fReal, fGk]);
  await sleep(5000);
  await page.evaluate(() => switchZone('gj'));
  await sleep(1500);
  const counts2 = await page.evaluate(() => ({
    gj: (index.gj || []).length,
    gk: (index.gk || []).length,
    gjQs: getZoneQuestions('gj', '__all__').length
  }));
  check('阶段2 前置：gj 有 2 个文件、gk 有 1 个文件', counts2.gj === 2 && counts2.gk === 1, JSON.stringify(counts2));
  check('阶段2 前置：gj 共 10 题', counts2.gjQs === 10, counts2.gjQs);

  await openProvincePanel(page);
  const s2 = await panelState(page);
  check('阶段2 混册后出现「模考」项', s2.hasMock === true, JSON.stringify(s2.values));
  check('阶段2 「模考」计数为 6 题', s2.mockCount === '6题', s2.mockCount);
  check('阶段2 「模考」排在真实省份之前（聚合项位置）',
    (() => {
      const v = s2.values;
      const iMock = v.indexOf('模考');
      const iProv = v.indexOf('辽宁') >= 0 ? v.indexOf('辽宁') : v.indexOf('北京');
      return iMock >= 0 && (iProv < 0 || iMock < iProv);
    })(), JSON.stringify(s2.values.slice(0, 8)));

  /* ---------- 阶段 3：选中「模考」→ 列表只剩模考册的 6 题 ---------- */
  await tapMock(page);
  const sel = await page.evaluate(() => {
    const arr = getFiltered();
    const mockIds = (index.gj || []).filter(m => /模考/.test(String(m.fileName))).map(m => String(m.id));
    return {
      prov: filterState.province,
      total: arr.length,
      fromMock: arr.filter(q => mockIds.indexOf(String(q._fileId)) >= 0).length,
      fileIds: Array.from(new Set(arr.map(q => String(q._fileId))))
    };
  });
  check('阶段3 选中后 filterState.province = 模考', sel.prov === '模考', sel.prov);
  check('阶段3 列表题数 = 6', sel.total === 6, sel.total);
  check('阶段3 这 6 题全部来自模考册', sel.fromMock === 6, sel.fromMock);
  check('阶段3 列表只涉及 1 个文件', sel.fileIds.length === 1, JSON.stringify(sel.fileIds));

  const summary = await page.evaluate(() => {
    const o = document.getElementById('provinceFilter').options[0];
    return o ? o.textContent.trim() : '';
  });
  check('阶段3 下拉摘要显示「模考」', summary === '模考', summary);

  /* ---------- 阶段 4：再点一次取消 → 恢复 10 题 ---------- */
  await tapMock(page);
  const back = await page.evaluate(() => ({
    prov: filterState.province,
    total: getFiltered().length,
    summary: document.getElementById('provinceFilter').options[0].textContent.trim()
  }));
  check('阶段4 取消后 province 回到 all', back.prov === 'all', back.prov);
  check('阶段4 取消后列表恢复 10 题', back.total === 10, back.total);
  check('阶段4 摘要回到「全部省份」', back.summary.indexOf('全部') === 0, back.summary);

  /* ---------- 阶段 5：gk 分区不应出现「模考」 ---------- */
  await closePanels(page);
  await page.evaluate(() => switchZone('gk'));
  await sleep(2200);
  await openProvincePanel(page);
  const s5 = await panelState(page);
  check('阶段5 gk 面板已打开', s5.open === true);
  check('阶段5 gk 分区面板无「模考」项', s5.hasMock === false, JSON.stringify(s5.values.slice(0, 8)));

  /* ---------- 阶段 6：切回 gj，「模考」仍在且可用 ---------- */
  await closePanels(page);
  await page.evaluate(() => switchZone('gj'));
  await sleep(2200);
  await openProvincePanel(page);
  const s6 = await panelState(page);
  check('阶段6 切回 gj 后「模考」项仍存在', s6.hasMock === true, JSON.stringify(s6.values.slice(0, 8)));
  await tapMock(page);
  const again = await page.evaluate(() => ({ prov: filterState.province, total: getFiltered().length }));
  check('阶段6 切回后再次筛选仍为 6 题', again.total === 6, JSON.stringify(again));

  check('阶段7 全程无 JS 报错', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n# pass ' + pass + ' / fail ' + fail);
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
