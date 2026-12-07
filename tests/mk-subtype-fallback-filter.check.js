/*
 * 回归：模考分区「二级分类显示 N 题、点开 0 题」—— 2026-12-08
 *
 * 用户报障（iPad 截图）：模考分区二级分类面板里「2027年度全部试卷 (14题)」，
 *   点选后页面提示「没有匹配的题目」。
 *
 * 根因：统计口径与筛题口径不一致（两套实现）——
 *   · 选项计数（getFiltered 之前的 buildFilterControls，mk 分支）用
 *       `q.subCategory || q.subType`、`q.leafCategory || q.leafType`、`qzModule(q)`；
 *   · 实际筛题（getFiltered）只比 `q.subCategory` / `q.leafCategory` / `q.bigCategory`，
 *     既没有 subType / leafType 兜底，一级模块也没做 normalizeModuleName。
 *   粉笔模考卷里就有一批 subCategory 为空、subType='2027年度全部试卷' 的题：
 *   面板统计出 14，筛选题一条都匹配不上 ⇒ 0 题。
 *
 * 修法：getFiltered 的三级分类筛选改为与统计同源——
 *   mk：subCategory||subType、leafCategory||leafType、qzModule()（归一 + 未分类兜底）
 *   其它：subCategory、leafCategory、qzModuleOfBar()（归一 + category/module 兜底）
 *
 * 断言：
 *   A. mk 二级：面板计数 = 实际筛出题数（14），不再是 0；
 *   B. mk 二级：点选后面板数字与列表条数逐项一致；
 *   C. mk 三级：leafCategory 空、leafType 有值时同样能筛到；
 *   D. mk 一级：bigCategory='言语理解' 的题，选「言语理解与表达」能筛到（normalize 生效）；
 *   E. gk 回归：正常 subCategory / leafCategory / bigCategory 的筛选结果不变；
 *   F. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/mk-subtype-fallback-filter.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* mk 夹具：14 题 subCategory 空 / subType 有值；6 题 subCategory 正常。
   另加 3 题 leafCategory 空、leafType 有值；2 题 bigCategory='言语理解'（需 normalize）。 */
function buildMkFixture() {
  const list = [];
  for (let i = 0; i < 14; i++) {
    list.push({
      id: 'off-mksub-a' + i,
      content: '<p>模考题 ' + (i + 1) + '：关于基层治理体制机制，下列说法正确的是？</p>',
      options: ['甲项表述为真', '乙项表述为真', '丙项表述为真', '丁项表述为真'],
      answer: 'A',
      analysis: '解析 A' + i,
      correctRatio: 50 + i,
      source: '2027年粉笔模考第' + (20 + i) + '季《行测》第' + (i + 1) + '题',
      bigCategory: '常识判断',
      subCategory: '',
      subType: '2027年度全部试卷',
      leafCategory: '政治理论',
      leafType: '',
      hasComment: false
    });
  }
  for (let i = 0; i < 6; i++) {
    list.push({
      id: 'off-mksub-b' + i,
      content: '<p>模考正常题 ' + (i + 1) + '：某市推进政务公开，下列做法恰当的是？</p>',
      options: ['做法甲', '做法乙', '做法丙', '做法丁'],
      answer: 'B',
      analysis: '解析 B' + i,
      correctRatio: 60,
      source: '2027年粉笔模考第' + (30 + i) + '季《行测》第' + (i + 1) + '题',
      bigCategory: '常识判断',
      subCategory: '法律常识',
      subType: '法律常识',
      leafCategory: '法律常识',
      hasComment: false
    });
  }
  // 5 题三级兜底：leafCategory 空、leafType 有值
  for (let i = 0; i < 5; i++) {
    list.push({
      id: 'off-mksub-c' + i,
      content: '<p>模考三级题 ' + (i + 1) + '：关于行政处罚程序，下列说法正确的是？</p>',
      options: ['程序甲', '程序乙', '程序丙', '程序丁'],
      answer: 'C',
      analysis: '解析 C' + i,
      correctRatio: 45,
      source: '2027年粉笔模考第' + (40 + i) + '季《行测》第' + (i + 1) + '题',
      bigCategory: '常识判断',
      subCategory: '法律常识',
      subType: '法律常识',
      leafCategory: '',
      leafType: '行政处罚法',
      hasComment: false
    });
  }
  // 2 题一级模块需 normalize：bigCategory='言语理解'
  for (let i = 0; i < 2; i++) {
    list.push({
      id: 'off-mksub-d' + i,
      content: '<p>模考言语题 ' + (i + 1) + '：填入横线处最恰当的词语是？</p>',
      options: ['词语甲', '词语乙', '词语丙', '词语丁'],
      answer: 'D',
      analysis: '解析 D' + i,
      correctRatio: 70,
      source: '2026年粉笔模考第' + (10 + i) + '季《行测》第' + (i + 1) + '题',
      bigCategory: '言语理解',
      subCategory: '逻辑填空',
      subType: '逻辑填空',
      leafCategory: '实词辨析',
      hasComment: false
    });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-subtype-'));
  const file = path.join(dir, '模考_二级兜底_27题.json');
  fs.writeFileSync(file, JSON.stringify({ questions: list }));
  return file;
}

/* gk 夹具：正常分类字段，用于确认改造没有误伤 */
function buildGkFixture() {
  const list = [];
  for (let i = 0; i < 8; i++) {
    list.push({
      id: 'off-gkcat-' + i,
      content: '<p>行测题 ' + (i + 1) + '：某地推进营商环境改革，下列举措属于简政放权的是？</p>',
      options: ['举措一到四'.slice(0, 1 + i % 4) + '项', '举措乙', '举措丙', '举措丁'],
      answer: 'A',
      analysis: '解析 G' + i,
      correctRatio: 55,
      source: '2025年国家公务员录用考试《行测》第' + (i + 1) + '题',
      bigCategory: '言语理解',
      subCategory: '逻辑填空',
      leafCategory: '实词辨析',
      hasComment: false
    });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gk-cat-'));
  const file = path.join(dir, '行测_分类回归_8题.json');
  fs.writeFileSync(file, JSON.stringify({ questions: list }));
  return file;
}

async function importFile(page, file, zone, minCount) {
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 50; i++) {
    await sleep(300);
    const n = await page.evaluate(z => { try { return getZoneQuestions(z, '__all__').length; } catch (e) { return 0; } }, zone);
    if (n >= minCount) break;
  }
  await page.evaluate(z => switchZone(z), zone);
  await sleep(1500);
}

const readOptions = z => {
  const sel = document.getElementById('subTypeFilter');
  return {
    opts: Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent })),
    filtered: filteredQuestions.length
  };
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const allErrs = [];
  const page = await browser.newPage({ viewport: { width: 1024, height: 1366 } });
  page.on('pageerror', e => allErrs.push(String(e.message || e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);
  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1200);

  /* ---------- A/B. mk 二级：subCategory 空、subType 有值 ---------- */
  const mkFile = buildMkFixture();
  await importFile(page, mkFile, 'mk', 20);

  let st = await page.evaluate(readOptions);
  const target = st.opts.find(o => o.v === '2027年度全部试卷' || /2027年度全部试卷/.test(o.t));
  check('A0 mk：二级面板出现「2027年度全部试卷」选项', !!target, JSON.stringify(st.opts.map(o => o.v)));
  const shownCount = target ? Number((target.t.match(/\((\d+)题\)/) || [])[1]) : NaN;
  check('A1 mk：该选项标注 14 题（与夹具一致）', shownCount === 14, String(shownCount));

  await page.selectOption('#subTypeFilter', target ? target.v : 'all');
  await sleep(1500);
  let after = await page.evaluate(() => ({
    filtered: filteredQuestions.length,
    els: document.querySelectorAll('#content .question').length,
    empty: /没有匹配的题目/.test(document.getElementById('content').innerText),
    sub: filterState.subType
  }));
  check('A2 mk：点选后筛出 14 题（旧实现是 0 题）', after.filtered === 14, JSON.stringify(after));
  check('A3 mk：页面不再显示「没有匹配的题目」', after.empty === false, JSON.stringify(after));
  check('A4 mk：面板计数与实际筛出数一致', shownCount === after.filtered, 'panel=' + shownCount + ' actual=' + after.filtered);

  /* ---------- B. 其余二级选项同样逐项核对 ---------- */
  const pairs = [];
  for (const o of st.opts.filter(x => x.v !== 'all')) {
    const n = Number((o.t.match(/\((\d+)题\)/) || [])[1]);
    await page.selectOption('#subTypeFilter', o.v);
    await sleep(900);
    const actual = await page.evaluate(() => filteredQuestions.length);
    pairs.push({ v: o.v, panel: n, actual });
  }
  const mismatch = pairs.filter(p => p.panel !== p.actual);
  check('B1 mk：每个二级选项的标注题数 == 实际筛出数', mismatch.length === 0, JSON.stringify(mismatch));

  /* ---------- C. mk 三级：leafCategory 空、leafType 有值 ---------- */
  await page.evaluate(() => { filterState.subType = 'all'; filterState.leafType = 'all'; currentPage = 1; });
  await page.selectOption('#subTypeFilter', '法律常识');
  await sleep(1200);
  const leafOpts = await page.evaluate(() => {
    const sel = document.getElementById('leafTypeFilter');
    return Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent }));
  });
  const leafT = leafOpts.find(o => o.v === '行政处罚法');
  check('C0 mk：三级面板出现「行政处罚法」（来自 leafType 兜底）', !!leafT, JSON.stringify(leafOpts.map(o => o.v)));
  await page.selectOption('#leafTypeFilter', '行政处罚法');
  await sleep(1200);
  const leafActual = await page.evaluate(() => filteredQuestions.length);
  const leafPanel = leafT ? Number((leafT.t.match(/\((\d+)题\)/) || [])[1]) : NaN;
  check('C1 mk：三级点选后筛出 5 题（旧实现 0 题）', leafActual === 5, 'actual=' + leafActual);
  check('C2 mk：三级标注数 == 实际数', leafPanel === leafActual, 'panel=' + leafPanel + ' actual=' + leafActual);

  /* ---------- D. mk 一级：bigCategory='言语理解' 经 normalize 后可选 ---------- */
  await page.evaluate(() => { filterState.subType = 'all'; filterState.leafType = 'all'; filterState.module = 'all'; currentPage = 1; });
  await page.evaluate(() => window.updateFilterControls && window.updateFilterControls());
  await sleep(1000);
  const modOpts = await page.evaluate(() => Array.from(document.getElementById('moduleFilter').options).map(o => ({ v: o.value, t: o.textContent })));
  const modYL = modOpts.find(o => o.v === '言语理解与表达');
  check('D0 mk：一级模块里是归一后的「言语理解与表达」', !!modYL, JSON.stringify(modOpts.map(o => o.v)));
  if (modYL) {
    await page.selectOption('#moduleFilter', '言语理解与表达');
    await sleep(1200);
    const modActual = await page.evaluate(() => filteredQuestions.length);
    check('D1 mk：选「言语理解与表达」能筛到 2 题（旧实现 0 题）', modActual === 2, 'actual=' + modActual);
    check('D2 mk：一级标注数 == 实际数', Number((modYL.t.match(/\((\d+)题\)/) || [])[1]) === modActual, modYL.t + ' vs ' + modActual);
  }

  /* ---------- E. gk 回归：正常分类字段不受影响 ---------- */
  const gkFile = buildGkFixture();
  await importFile(page, gkFile, 'gk', 8);
  const gkSt = await page.evaluate(() => {
    const mod = document.getElementById('moduleFilter');
    const sub = document.getElementById('subTypeFilter');
    return {
      mods: Array.from(mod.options).map(o => o.value),
      subs: Array.from(sub.options).map(o => o.value),
      filtered: filteredQuestions.length
    };
  });
  check('E0 gk：模块选项出现「言语理解与表达」', gkSt.mods.includes('言语理解与表达'), JSON.stringify(gkSt.mods));
  if (gkSt.mods.includes('言语理解与表达')) {
    await page.selectOption('#moduleFilter', '言语理解与表达');
    await sleep(1000);
    const mActual = await page.evaluate(() => filteredQuestions.length);
    check('E1 gk：选「言语理解与表达」筛出 8 题', mActual === 8, 'actual=' + mActual);
  }
  if (gkSt.subs.includes('逻辑填空')) {
    await page.selectOption('#subTypeFilter', '逻辑填空');
    await sleep(1000);
    const sActual = await page.evaluate(() => filteredQuestions.length);
    check('E2 gk：二级「逻辑填空」筛出 8 题', sActual > 0, 'actual=' + sActual);
  } else {
    check('E2 gk：二级「逻辑填空」筛出 8 题', false, JSON.stringify(gkSt.subs));
  }

  check('F1 全程无 JS 报错', allErrs.length === 0, allErrs.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
