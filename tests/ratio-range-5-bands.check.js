/**
 * 回归：正确率区间由 4 段改为 5 段（0-20 / 21-40 / 41-60 / 61-80 / 81-100）—— 2026-12-13
 *
 * 背景：用户按「全区间全局策略」重划正确率区间，要求只换区间、保留全部既有功能。
 *   旧版：0-40 / 41-60 / 61-80 / 81-100（4 段）。
 *   新版：0-20（深渊/争议，全局避开）、21-40（攻坚，强化期专项）、41-60（黄金易错，提分主力）、
 *         61-80（基础巩固）、81-100（舒适送分）。
 *
 * 判据（只看 DOM 与公开状态，不读内部计数函数，避免自证）：
 *   ① 面板区间项恰好 5 个，文案为「段名 X-Y% (N题)」（不含「正确率」）且顺序升序；
 *   ② 原生 #sortFilter 的 range 选项同样 5 个（两处选项不允许漂移）；
 *   ③ 五段题数之和 == 全部区间题数（夹具每题都有正确率 ⇒ 应严格相等，不允许漏段/重段）；
 *   ④ 边界值 20 / 40 / 60 / 80 落在「含下界」的段（20→0-20，40→21-40，60→41-60，80→61-80）；
 *   ⑤ 每段选中后，列表题数 == 该段标注题数；
 *   ⑥ 按钮摘要显示所选段（如「默认顺序 沉淀 61-80%」）；
 *   ⑦ 已废弃的旧值（range0_40）会被归一成「全部区间」，不留下空白下拉 / 静默失效；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ratio-range-5-bands.check.js
 *   源题库可用 SRC_FILE 覆盖（默认 题库/2800题_官方分类版/2800题_合并.json）。
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'ratio-5band-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 夹具：40 题，正确率按 [0, 20, 21, 40, 41, 60, 61, 80, 81, 100] 轮转，
   正好把「边界值」与「段内值」都覆盖一遍；每题都有正确率，故五段之和应严格等于总数。 */
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const pool = (src.questions || []).slice(0, 60);
  if (pool.length < 40) return null;
  const ratios = [0, 20, 21, 40, 41, 60, 61, 80, 81, 100];
  const out = [];
  for (let i = 0; i < 40; i++) {
    const c = JSON.parse(JSON.stringify(pool[i]));
    const meta = Object.assign({}, c.questionMeta);
    meta.correctRatio = ratios[i % ratios.length];
    c.questionMeta = meta;
    c.correctRatio = ratios[i % ratios.length];
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    out.push(c);
  }
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_五区间边界测试40题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_五区间边界测试', questionCount: out.length, questions: out }));
  return file;
}

const num = s => { const m = String(s || '').match(/\((\d+)题\)/); return m ? Number(m[1]) : null; };
const readPanel = p => p.evaluate(() => {
  const out = [];
  document.querySelectorAll('#sfMultiPanel .sf-opt[data-group="range"]').forEach(o => {
    const v = o.getAttribute('data-value');
    if (v === 'all') return;   /* 「全部区间」单独读文案，不进 5 段列表 */
    out.push({ v, text: o.textContent.trim(), title: o.getAttribute('title') || '' });
  });
  return out;
});
const readSelectRanges = p => p.evaluate(() => Array.prototype.slice
  .call(document.getElementById('sortFilter').options)
  .filter(o => /^range/.test(o.value)).map(o => ({ v: o.value, text: o.textContent.trim() })));
const listTotal = p => p.evaluate(() => {
  const el = document.getElementById('pageMeta');
  const m = (el.textContent || '').match(/共\s*(\d+)\s*题/);
  if (m) return Number(m[1]);
  return document.querySelectorAll('#content .question-card, #content .q-card, #content [id^="question-"]').length;
});
const pickRange = async (p, v) => {
  await p.evaluate(val => {
    document.getElementById('sfMultiBtn').click();
    const o = document.querySelector('#sfMultiPanel .sf-opt[data-group="range"][data-value="' + val + '"]');
    if (o) o.click();
  }, v);
  await sleep(600);
};

(async () => {
  const file = buildFixture();
  if (!file) { console.error('缺少源题库（或题目不足 40 道）：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1400);
  await p.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 50; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1400);

  // —— ①② 选项集合：面板 5 段 + 原生下拉 5 段 ——
  await p.evaluate(() => document.getElementById('sfMultiBtn').click());
  await sleep(400);
  const panel = await readPanel(p);
  console.log('  面板区间项:', JSON.stringify(panel.map(o => o.v + '=' + o.text)));
  const wantVals = ['range0_20', 'range21_40', 'range41_60', 'range61_80', 'range81_100'];
  check('① 面板区间项恰好 5 个（全部区间另计）', panel.length === 5, panel.length + ' 项');
  check('① 段值 / 顺序与定义一致', panel.map(o => o.v).join(',') === wantVals.join(','), panel.map(o => o.v).join(','));
  const wantTexts = ['0-20%', '21-40%', '41-60%', '61-80%', '81-100%'];
  /* [RANGE 2026-12-13c] 用户要求选项里不再出现「正确率」三字，改为段名：
     文案形如「幽微 0-20% (8题)」——段名开头、百分比紧随、不含「正确率」。 */
  const wantNames = ['幽微', '涉险', '顿悟', '沉淀', '归真'];
  check('① 段名 + 边界同排显示（不含「正确率」）',
    wantTexts.every((t, i) => panel[i].text.indexOf(wantNames[i]) === 0
      && panel[i].text.indexOf(t) === wantNames[i].length + 1
      && panel[i].text.indexOf('正确率') < 0),
    panel.map(o => o.text).join(' | '));
  /* 原生下拉保留 emoji 前缀（只有自绘面板剥掉），因此这里只断言「含段名、不含正确率」 */
  const selTexts = await readSelectRanges(p);
  check('① 下拉选项同样不含「正确率」且带段名',
    selTexts.every((o, i) => o.text.indexOf(wantNames[i]) >= 0 && o.text.indexOf('正确率') < 0),
    selTexts.map(o => o.text).join(' | '));
  check('① 每段带策略提示（title）', panel.every(o => o.title.length > 6), panel.map(o => o.title.slice(0, 10)).join(' | '));
  check('① 提示以段名开头且保留原解释',
    panel.every((o, i) => o.title.indexOf(wantNames[i]) === 0 && o.title.indexOf('区') > 0),
    panel.map(o => o.title.slice(0, 12)).join(' | '));

  const selRanges = await readSelectRanges(p);
  check('② 原生下拉 range 选项同为 5 个', selRanges.length === 5, selRanges.length + ' 项');
  check('② 两处选项值一致（不许漂移）', selRanges.map(o => o.v).join(',') === wantVals.join(','), selRanges.map(o => o.v).join(','));

  // —— ③ 五段之和 == 全部区间（夹具每题都有正确率）——
  const allText = await p.evaluate(() => {
    const o = document.querySelector('#sfMultiPanel .sf-opt[data-group="range"][data-value="all"]');
    return o ? o.textContent.trim() : '';
  });
  const totalAll = num(allText);
  const sum = panel.reduce((a, o) => a + (num(o.text) || 0), 0);
  check('③ 五段题数之和 == 全部区间题数', totalAll !== null && sum === totalAll, sum + ' vs ' + totalAll);

  // —— ④⑤ 边界归属 + 列表题数一致 ——
  /* 夹具每 10 题一轮，每轮 10 个值各 1 题 ⇒ 40 题下各段期望：
     0-20 含 0/20/21? 不：21 属 21-40。0-20 = {0,20} → 2/轮 ×4 = 8 题；
     21-40 = {21,40} → 8；41-60 = {41,60} → 8；61-80 = {61,80} → 8；81-100 = {81,100} → 8。 */
  const expect = { range0_20: 8, range21_40: 8, range41_60: 8, range61_80: 8, range81_100: 8 };
  for (const v of wantVals) {
    const labelN = num(panel.find(o => o.v === v).text);
    check('④ ' + v + ' 边界归属正确（' + expect[v] + ' 题）', labelN === expect[v], labelN + ' vs ' + expect[v]);
    await pickRange(p, v);
    const shown = await listTotal(p);
    check('⑤ ' + v + ' 列表题数 == 标注题数', shown === labelN, shown + ' vs ' + labelN);
  }

  // —— ⑥ 按钮摘要 ——
  await pickRange(p, 'range61_80');
  const label = await p.evaluate(() => document.getElementById('sfMultiLabel').textContent.trim());
  check('⑥ 按钮摘要显示所选段', /61-80%/.test(label), label);

  // —— ⑦ 旧值归一 ——
  const legacy = await p.evaluate(() => ({
    norm: normalizeRatioRangeValue('range0_40'),
    normOk: normalizeRatioRangeValue('range61_80'),
    applied: (function () {
      filterState.ratioRange = 'range0_40';
      applyFilterStateToUI();
      return { ratioRange: filterState.ratioRange, selVal: document.getElementById('sortFilter').value };
    })()
  }));
  console.log('  旧值归一:', JSON.stringify(legacy));
  check('⑦ 废弃值 range0_40 归一为 all', legacy.norm === 'all', legacy.norm);
  check('⑦ 合法值原样保留', legacy.normOk === 'range61_80', legacy.normOk);
  check('⑦ 回填 UI 后状态与下拉都回到 all', legacy.applied.ratioRange === 'all', JSON.stringify(legacy.applied));

  // —— ⑧ 收尾 ——
  await pickRange(p, 'all');
  check('⑧ 切回全部区间列表恢复', (await listTotal(p)) === totalAll, totalAll);
  check('⑧ 无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
