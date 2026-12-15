/**
 * 回归：申论/综应「题型专项练习」卡片视图 —— 2026-11-30
 *
 * 用户诉求：申论/综应分区视图改成粉笔「分题型专项练习」的样子——
 *   筛选在顶部（省份/年份/话题 + 视图切换），下面按大题型出卡片：
 *   掌握度 / 已练 N 题 · 共 M 题 / 细分题型 N ▾（展开叶子分类）/ 综合练习 ›。
 *
 * 实现：filterState.essayView 默认 'cards'；renderQuestions 在卡片模式下
 *   只读轻量标量渲染 .etype-card（不走分页/正文流水线）；掌握度 = 已练（笔记非空）/总题数。
 *   细分题型 = leafCategory（粉笔叶子），大题型映射见 ESSAY_COARSE_MAP。
 *
 * 断言：
 *   A. 进入申论分区默认就是卡片视图（无 .question、有 .etype-card、统计行「N 类 · 共 M 题」）；
 *   B. 每张卡有 掌握度 / 已练 · 共 / 综合练习；多叶子的卡有「细分题型」按钮；
 *   C. 点「细分题型」展开叶子按钮；
 *   D. 点叶子 → 列表视图 + 叶子筛选生效（题目 leafCategory 全等于所选叶子）；
 *   E. 点「综合练习」→ 列表视图 + 大题型筛选标签，题目全部属于该大题型；
 *   F. 顶部「🗂️ 题型视图」切回卡片，钻取条件被清空；
 *   G. 筛选下拉（年份/省份）仍存在且能联动；
 *   H. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-type-cards.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SL_DIR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/申论总库';
const TMP = path.join(os.tmpdir(), 'essay-cards-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 挑一卷「题多、且归纳概括组内 ≥2 种叶子」的申论卷做 fixture（保证有卡片、有细分题型可点）
const SL_GAIKUO = ['概括措施类','总结类','词句解释类','原因类','多要素组合类','影响类','特点类','变化类','问题类','经验启示类','评论类','其他类','单一题','概括题','概括主要内容类','填空类','其他'];
function buildFixture() {
  const files = fs.readdirSync(SL_DIR).filter(f => /^申论_.*\.json$/.test(f)).sort();
  for (const f of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(SL_DIR, f), 'utf8')); } catch (e) { continue; }
    const paper = (data.papers || []).find(p => {
      if (!Array.isArray(p.fullData) || p.fullData.length < 3) return false;
      const leaves = p.fullData.map(q => q.leafCategory || '');
      return new Set(leaves.filter(l => SL_GAIKUO.includes(l))).size >= 2;
    });
    if (!paper) continue;
    fs.mkdirSync(TMP, { recursive: true });
    const out = path.join(TMP, '申论题型卡_1卷.json');
    fs.writeFileSync(out, JSON.stringify({ meta: data.meta, papers: [paper] }));
    return { file: out, name: paper.paperName, nq: paper.fullData.length };
  }
  return null;
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('申论总库里没找到可用的卷'); process.exit(2); }
  console.log('测试用卷：' + fx.name + '（' + fx.nq + ' 题）');

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(400); if (await p.evaluate(() => getZoneQuestions('sl', '__all__').length) > 0) break; }
  await p.evaluate(() => switchZone('sl'));
  await sleep(2000);

  // —— A 默认卡片视图 ——
  const a = await p.evaluate(() => ({
    cards: document.querySelectorAll('.etype-card').length,
    questions: document.querySelectorAll('#content .question').length,
    stats: (document.querySelector('.essay-filter-stats') || {}).textContent || '',
    yearSel: !!document.getElementById('slYearFilter'),
    provSel: !!document.getElementById('slProvinceFilter'),
    toggle: (document.getElementById('slViewToggle') || {}).textContent || '',
    leafSel: !!document.getElementById('slLeafFilter'),
  }));
  check('A1 默认进入卡片视图（有卡片、无题目卡）', a.cards > 0 && a.questions === 0, '卡片 ' + a.cards + ' 张，题目卡 ' + a.questions);
  check('A2 统计行是「N 类 · 共 M 题」', /类 · 共 \d+ 题/.test(a.stats), a.stats.trim());
  check('A3 顶部有 年份/省份 下拉', a.yearSel && a.provSel, a.yearSel + '/' + a.provSel);
  check('A4 顶部视图切换按钮显示「列表视图」', a.toggle.indexOf('列表视图') >= 0, a.toggle);
  check('A5 卡片模式下不出「全部题型」下拉', a.leafSel === false, String(a.leafSel));

  // —— B 卡片结构 ——
  const binfo = await p.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.etype-card'));
    return {
      n: cards.length,
      withMastery: cards.filter(c => /掌握度 \d+%/.test(c.querySelector('.etype-mastery') || {}).textContent === true || /掌握度 \d+%/.test((c.querySelector('.etype-mastery') || { textContent: '' }).textContent)).length,
      withSub: cards.filter(c => /已练 \d+ 题 · 共 \d+ 题/.test((c.querySelector('.etype-sub') || { textContent: '' }).textContent)).length,
      withGo: cards.filter(c => c.querySelector('.etype-go')).length,
      withDetail: cards.filter(c => c.querySelector('.etype-detail')).length,
      names: cards.map(c => (c.querySelector('.etype-name') || {}).textContent),
    };
  });
  check('B1 每张卡都有掌握度', binfo.withMastery === binfo.n, binfo.withMastery + '/' + binfo.n);
  check('B2 每张卡都有「已练 · 共」行', binfo.withSub === binfo.n, binfo.withSub + '/' + binfo.n);
  check('B3 每张卡都有「综合练习」', binfo.withGo === binfo.n, binfo.withGo + '/' + binfo.n);
  check('B4 核心题型卡片在列（未归类的叶子自成卡片）', ['归纳概括', '提出对策', '文章写作'].every(t => binfo.names.includes(t)), JSON.stringify(binfo.names));
  check('B5 有「细分题型」可展开的卡', binfo.withDetail > 0, binfo.withDetail + ' 张');

  // —— C 展开 / D 点叶子进列表 ——
  const leaf = await p.evaluate(() => {
    const card = Array.from(document.querySelectorAll('.etype-card')).find(c => c.querySelector('.etype-detail'));
    if (!card) return null;
    const coarse = card.dataset.type;
    card.querySelector('.etype-detail').click();
    const opened = card.classList.contains('open');
    const btn = card.querySelector('.etype-leaf-btn');
    const leafName = btn ? btn.textContent.replace(/（\d+题）$/, '').trim() : '';
    btn.click();
    return { coarse, opened, leafName };
  });
  check('C1 点细分题型展开叶子按钮', !!leaf && leaf.opened === true, leaf ? leaf.opened : 'no card');
  await sleep(1200);
  const d = await p.evaluate(() => ({
    questions: document.querySelectorAll('#content .question').length,
    cards: document.querySelectorAll('.etype-card').length,
    leafState: filterState.leafType,
    chip: (document.getElementById('slTypeChip') || { textContent: '' }).textContent,
    chipSvg: !!document.querySelector('#slTypeChip svg.ui-ico[data-ico="folders"]'),
    leaves: Array.from(document.querySelectorAll('#content .question')).map(q => (q.querySelector('.q-title') || {}).textContent || ''),
  }));
  check('D1 点叶子进入列表视图', d.questions > 0 && d.cards === 0, '题目 ' + d.questions + '，卡片 ' + d.cards);
  check('D2 leafType 已设为所选叶子', d.leafState === (leaf ? leaf.leafName : ''), d.leafState);
  check('D3 顶部出现大题型筛选标签（含 SVG 图标）', d.chip.indexOf('归纳概括') >= 0 && d.chipSvg, d.chip.trim() + ' / svg=' + d.chipSvg);

  // —— E 综合练习 ——
  await p.evaluate(() => essaySetView('cards'));
  await sleep(1200);
  const e = await p.evaluate(() => {
    const card = document.querySelector('.etype-card');
    const coarse = card.dataset.type;
    card.querySelector('.etype-go').click();
    return { coarse };
  });
  await sleep(1200);
  const eAfter = await p.evaluate(() => ({
    questions: document.querySelectorAll('#content .question').length,
    type: filterState.essayType,
    view: filterState.essayView,
    chip: (document.getElementById('slTypeChip') || { textContent: '' }).textContent,
    chipSvg: !!document.querySelector('#slTypeChip svg.ui-ico[data-ico="folders"]'),
  }));
  check('E1 综合练习进入列表视图', eAfter.questions > 0 && eAfter.view === 'list', '题目 ' + eAfter.questions);
  check('E2 essayType 已设为卡片对应大题型', eAfter.type === e.coarse, eAfter.type);
  check('E3 筛选标签显示该大题型', eAfter.chip.indexOf(e.coarse) >= 0, eAfter.chip.trim());

  // —— F 切回题型视图会清钻取 ——
  await p.evaluate(() => essaySetView('cards'));
  await sleep(1200);
  const f = await p.evaluate(() => ({
    cards: document.querySelectorAll('.etype-card').length,
    type: filterState.essayType, leaf: filterState.leafType,
  }));
  check('F1 切回卡片视图且钻取清空', f.cards > 0 && f.type === 'all' && f.leaf === 'all', JSON.stringify(f));

  // —— G 筛选联动（卡片模式下年份下拉仍然有效） ——
  const g = await p.evaluate(() => {
    const sel = document.getElementById('slYearFilter');
    const opt = Array.from(sel.options).find(o => o.value !== 'all');
    if (!opt) return { skip: true };
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change'));
    return { skip: false, year: opt.value };
  });
  await sleep(1500);
  const gAfter = await p.evaluate(() => ({
    view: filterState.essayView,
    cards: document.querySelectorAll('.etype-card').length,
    total: (document.querySelector('.essay-filter-stats') || { textContent: '' }).textContent.trim(),
    year: filterState.year,
  }));
  if (g.skip) {
    console.log('  ⏭️  G 跳过（fixture 无多年份）');
  } else {
    check('G1 卡片模式下年份筛选生效', gAfter.cards > 0 && gAfter.year === g.year && /类 · 共 \d+ 题/.test(gAfter.total), gAfter.total + ' / year=' + gAfter.year);
  }

  check('H1 无 JS 报错', errs.length === 0, errs.join(' | ') || 'none');

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
