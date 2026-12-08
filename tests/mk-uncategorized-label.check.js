/*
 * 回归：模考分区「2027年度全部试卷」伪二级分类 —— 2026-12-08 数据修正验收
 *
 * 背景（承接 mk-subtype-fallback-filter.check.js）：
 *   深圳卷 14 题（第36-40 / 51-55 / 71-74）的 subCategory 原本整个键不存在，
 *   前端 backfillFileCategories() 拿文件名兜底成 subType='2027年度全部试卷'，
 *   于是二级面板出现一个冒充分类「2027年度全部试卷 (14题)」。
 *
 * 数据侧修正（本测试的输入形态）：
 *   题库侧把这 14 题的 subCategory / leafCategory 显式写成「未分类」
 *   （官方收藏树对深圳特色题型只返回一级，按官方口径不许自造二级名）。
 *   另 2 题（第15/68题）只有二级，三级补「未分类」。
 *
 * 断言：
 *   G0 mk 二级面板出现「未分类」，标注 14 题；
 *   G1 mk 二级面板不再出现「2027年度全部试卷」；
 *   G2 点选「未分类」筛出 14 题，且不提示「没有匹配的题目」；
 *   G3 三级面板出现「未分类」，标注 14 题、点选后同样 14 题；
 *   G4 一级面板计数：判断推理 5 / 数量关系 5 / 言语理解与表达 4；
 *   G5 既有真实二级分类（时事政治 / 逻辑填空）不受影响，仍各 1 题；
 *   G6 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/mk-uncategorized-label.check.js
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

/* 夹具严格照修好后的题库字段构造：
   - 14 题：一级三档，二级/三级都是「未分类」（对应深圳卷 36-40/51-55/71-74）
   - 2 题：二级是真实值，三级「未分类」（对应深圳卷 15/68）
   - 6 题：完全正常的分类，用来确认面板计数没被兜底逻辑污染 */
function buildFixture() {
  const list = [];
  const groups = [
    { big: '判断推理', stem: '事件排序：某社区推进垃圾分类，下列事件排序最合理的是' },
    { big: '数量关系', stem: '数字推理：观察下列数列的规律，括号处应填入' },
    { big: '言语理解与表达', stem: '病句辨析：下列语句中，有语病的一句是' }
  ];
  const per = [5, 5, 4];
  let n = 0;
  groups.forEach((g, gi) => {
    for (let i = 0; i < per[gi]; i++) {
      n++;
      list.push({
        id: 'off-mkunc-a' + n,
        content: '<p>' + g.stem + '（第 ' + n + ' 题）：选项内容互不相同以避开指纹去重。</p>',
        options: ['选项甲' + n, '选项乙' + n, '选项丙' + n, '选项丁' + n],
        answer: 'A',
        analysis: '解析 A' + n,
        correctRatio: 40 + n,
        source: '2027上半年省考第一季行测模考大赛（深圳卷）第' + (35 + n) + '题',
        bigCategory: g.big,
        subCategory: '未分类',
        leafCategory: '未分类',
        hasComment: false
      });
    }
  });
  // 2 题：只有二级
  list.push({
    id: 'off-mkunc-b1',
    content: '<p>时政题：关于深圳“十五五”时期的部署，下列说法正确的是（第 15 题）。</p>',
    options: ['表述甲', '表述乙', '表述丙', '表述丁'],
    answer: 'B', analysis: '解析 B1', correctRatio: 62,
    source: '2027上半年省考第一季行测模考大赛（深圳卷）第15题',
    bigCategory: '政治理论', subCategory: '时事政治', leafCategory: '未分类',
    hasComment: false
  });
  list.push({
    id: 'off-mkunc-b2',
    content: '<p>逻辑填空题：年轻干部培养如同“墩苗”，横线处最恰当的是（第 68 题）。</p>',
    options: ['词语甲', '词语乙', '词语丙', '词语丁'],
    answer: 'C', analysis: '解析 C1', correctRatio: 55,
    source: '2027上半年省考第一季行测模考大赛（深圳卷）第68题',
    bigCategory: '言语理解与表达', subCategory: '逻辑填空', leafCategory: '未分类',
    hasComment: false
  });
  // 6 题正常分类
  for (let i = 0; i < 6; i++) {
    list.push({
      id: 'off-mkunc-c' + i,
      content: '<p>正常分类模考题 ' + (i + 1) + '：下列说法正确的是。</p>',
      options: ['甲说', '乙说', '丙说', '丁说'],
      answer: 'D', analysis: '解析 D' + i, correctRatio: 70,
      source: '2026下半年省考第三十七季行测模考大赛（山东卷）第' + (i + 1) + '题',
      bigCategory: '常识判断', subCategory: '法律常识', leafCategory: '民法典',
      hasComment: false
    });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-uncat-'));
  const file = path.join(dir, '模考_深圳卷未分类_22题.json');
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

const optList = id => {
  const sel = document.getElementById(id);
  return Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent }));
};
const countOf = o => Number((String(o.t).match(/\((\d+)题\)/) || [])[1]);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errs = [];
  const page = await browser.newPage({ viewport: { width: 1024, height: 1366 } });
  page.on('pageerror', e => errs.push(String(e.message || e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);
  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1200);

  await importFile(page, buildFixture(), 'mk', 20);

  /* ---------- G0/G1 二级面板 ---------- */
  const subs = await page.evaluate(optList, 'subTypeFilter');
  const uncat = subs.find(o => o.v === '未分类');
  const fake = subs.find(o => o.v === '2027年度全部试卷' || /2027年度全部试卷/.test(o.t));
  check('G0 mk 二级面板出现「未分类」', !!uncat, JSON.stringify(subs.map(o => o.v)));
  check('G0b 「未分类」标注 14 题', uncat && countOf(uncat) === 14, uncat ? uncat.t : 'missing');
  check('G1 二级面板不再出现「2027年度全部试卷」', !fake, fake ? fake.t : '');

  /* ---------- G2 点选未分类 ---------- */
  if (uncat) {
    await page.selectOption('#subTypeFilter', '未分类');
    await sleep(1500);
    const r = await page.evaluate(() => ({
      filtered: filteredQuestions.length,
      els: document.querySelectorAll('#content .question').length,
      empty: /没有匹配的题目/.test(document.getElementById('content').innerText)
    }));
    check('G2 点选「未分类」筛出 14 题', r.filtered === 14, JSON.stringify(r));
    check('G2b 不显示「没有匹配的题目」', r.empty === false, JSON.stringify(r));
  } else {
    check('G2 点选「未分类」筛出 14 题', false, 'no option');
    check('G2b 不显示「没有匹配的题目」', false, 'no option');
  }

  /* ---------- G3 三级面板 ---------- */
  await page.selectOption('#subTypeFilter', '未分类');
  await sleep(1200);
  const leaves = await page.evaluate(optList, 'leafTypeFilter');
  const leafUncat = leaves.find(o => o.v === '未分类');
  const leafFake = leaves.find(o => /2027年度全部试卷/.test(o.t));
  check('G3 三级面板出现「未分类」', !!leafUncat, JSON.stringify(leaves.map(o => o.v)));
  check('G3b 三级「未分类」标注 14 题', leafUncat && countOf(leafUncat) === 14, leafUncat ? leafUncat.t : 'missing');
  check('G3c 三级面板不出现「2027年度全部试卷」', !leafFake, leafFake ? leafFake.t : '');

  /* ---------- G4 一级计数 ---------- */
  await page.evaluate(() => { filterState.subType = 'all'; filterState.leafType = 'all'; filterState.module = 'all'; currentPage = 1; });
  await page.evaluate(() => window.updateFilterControls && window.updateFilterControls());
  await sleep(1000);
  const mods = await page.evaluate(optList, 'moduleFilter');
  // 言语 5 = 4 道未分类（病句）+ 1 道逻辑填空；政治理论 1 单独校验
  const want = { '判断推理': 5, '数量关系': 5, '言语理解与表达': 5, '常识判断': 6, '政治理论': 1 };
  const got = {};
  for (const k of Object.keys(want)) {
    const o = mods.find(x => x.v === k);
    got[k] = o ? countOf(o) : null;
  }
  check('G4 一级模块计数与夹具一致', Object.keys(want).every(k => got[k] === want[k]),
    JSON.stringify({ want, got }));

  /* ---------- G5 真实二级分类不受影响 ---------- */
  const real1 = subs.find(o => o.v === '时事政治');
  const real2 = subs.find(o => o.v === '逻辑填空');
  check('G5 二级「时事政治」仍 1 题', real1 && countOf(real1) === 1, real1 ? real1.t : 'missing');
  check('G5b 二级「逻辑填空」仍 1 题', real2 && countOf(real2) === 1, real2 ? real2.t : 'missing');

  check('G6 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
