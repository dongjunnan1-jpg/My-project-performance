/**
 * 回归：复盘内「筛选面板的题数 = 复盘题数」+ 复盘统一图标 —— 2026-12-09f
 *
 * 用户诉求原文（节选）：
 *   ①「复盘前面那个图标不专业，把它统一替换成一个更高大上一点的图标」；
 *   ②「进入复盘后筛选……它那个年份那些题数还是原来这全部的题数，而不是说复盘的题数。
 *      就年份、地区，以及题型都要按照进入复盘以后，就要按照复盘的题数来进行」。
 *
 * 实现口径：
 *   · qzIsDoneQuestion() 是「做过」的唯一判定（答题记录非空 或 在错题集里）；
 *   · getFiltered() 在 reviewMode 下先按 qzIsDoneQuestion 收窄基数 ⇒
 *     年份 / 地区 / 状态 / 来源的 facet 计数（都走 getFiltered）自动变成复盘口径；
 *   · getFilterCountBaseQuestions() 同样收窄 ⇒ 模块条 / 三级题型的 (N题) 也跟着变；
 *   · reviewStatusAbsorbed()：复盘里 answered / unanswered 被池语义吸收，避免二次状态过滤
 *     把「只有错题记录、没有答题记录」的题漏掉（否则面板数字与池对不上）；
 *   · filterCountSignature() 纳入 reviewMode / 错题集版本 ⇒ 进 / 出复盘缓存必然失效；
 *   · startReview() / refreshReviewPoolFromFilters() 在复盘态主动 refreshFilterCounters()。
 *
 * 断言：
 *   ① 正常态：年份 / 地区 / 模块的题数合计 = 分区全量（10 题）；
 *   ② 只做 2024 年那 3 题 → 进复盘：池 = 3；
 *   ③ 复盘里年份下拉：2024 年 = 3 题，其余年份 = 0 题，合计 = 池；
 *   ④ 复盘里地区下拉：国考 = 3 题，省考 = 0 题（做的都是国考卷）；
 *   ⑤ 复盘里模块条计数之和 = 池（不是 10）；
 *   ⑥ 复盘里三级题型（细分）下拉计数之和 = 池；
 *   ⑦ 复盘里手动选「只显示未做」：池不塌、年份合计仍 = 池（状态被吸收）；
 *   ⑧ 退出复盘：年份 / 地区 / 模块数字回到全量口径；
 *   ⑨ 图标：复盘范围条 / 题头「复盘 · 来源」/ 侧栏复盘统计与复盘池 均为 SVG 线性图标，
 *      文本里不再出现 🔄；
 *   ⑩ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-facet-scope.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-facet-scope-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 夹具：12 题（三个模块各 4 题），年份 / 地区按 i 分三轮（3 个年份、国考 + 2 个省份） */
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达'].forEach(mod => {
    (by[mod] || []).slice(0, 4).forEach(q => pool.push(q));
  });
  if (pool.length < 9) return null;
  const years = ['2024', '2019', '2021'];
  const places = ['国家公务员录用考试《行测》（副省）', '广东省公务员录用考试《行测》', '山东省公务员录用考试《行测》'];
  const out = pool.slice(0, 12).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = years[i % 3] + '年' + places[i % 3] + '第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘计数口径10题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘计数口径10题', questionCount: out.length, questions: out }));
  return file;
}

/* 读某个下拉里「某选项 → 题数」；年份用全角括号（N题），地区用半角，两种都接受 */
const readSelectCounts = (p, sel) => p.evaluate(s => {
  const el = document.querySelector(s);
  if (!el) return null;
  const map = {};
  for (const o of el.options) {
    if (o.value === 'all') continue;
    const m = /[(（](\d+)\s*题[)）]/.exec(o.textContent);
    map[o.value] = m ? Number(m[1]) : null;
  }
  return map;
}, sel);

const sumVals = o => Object.values(o || {}).reduce((a, b) => a + (b || 0), 0);

/* 模块条上每个按钮的计数（只统计 >0 的按钮，与 DOM 一致） */
const readModuleBar = p => p.evaluate(() => {
  const out = {};
  document.querySelectorAll('#moduleBar .module-btn').forEach(b => {
    const v = b.dataset.module;
    const m = /(\d+)\s*题/.exec((b.querySelector('.count') || {}).textContent || '');
    if (v && v !== 'all' && m) out[v] = Number(m[1]);
  });
  return out;
});

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1024, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 10) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // ① 正常态：全量口径
  const total = await p.evaluate(() => getZoneQuestions(activeZone, '__all__').length);
  const y0 = await readSelectCounts(p, '#yearFilter');
  const pr0 = await readSelectCounts(p, '#provinceFilter');
  const mb0 = await readModuleBar(p);
  console.log('  正常态 年份:', JSON.stringify(y0), '地区:', JSON.stringify(pr0), '模块:', JSON.stringify(mb0));
  check('① 正常态年份合计 = 分区全量', sumVals(y0) === total, sumVals(y0) + ' vs ' + total);
  check('① 正常态模块合计 = 分区全量', sumVals(mb0) === total, sumVals(mb0) + ' vs ' + total);
  check('① 正常态年份选项 ≥ 3 个年份', Object.keys(y0).length >= 3, Object.keys(y0).join(','));
  check('① 正常态模块选项 ≥ 2 个模块', Object.keys(mb0).length >= 2, Object.keys(mb0).join(','));

  // 只做 2024 年那批题（夹具里 i % 3 === 0）
  const answered = await p.evaluate(() => {
    const qs = filteredQuestions.filter(q => String(q.source).indexOf('2024年') === 0);
    let n = 0;
    qs.forEach(q => {
      const el = document.querySelector('#q-' + q._key);
      if (!el) return;
      const o = el.querySelector('.q-options .option');
      if (o) { o.click(); n++; }
    });
    return { n, keys: qs.map(q => q._key) };
  });
  await sleep(1200);
  check('② 已作答若干道 2024 年题（≥1）', answered.n >= 1, answered.n);

  // ② 进复盘
  await p.click('#reviewEntryBtn');
  await sleep(1500);
  const pool = await p.evaluate(() => reviewSession.keys.length);
  const doneTotal = await p.evaluate(() => getZoneQuestions(activeZone, '__all__').filter(q =>
    (q._answered !== undefined && q._answered !== null) || !!(wrongSet[activeZone] && wrongSet[activeZone][q._key])).length);
  check('② 复盘池 = 已做过的题数（= 刚作答的题数）',
    pool === answered.n && pool === doneTotal, pool + ' vs 作答 ' + answered.n + ' / 已做 ' + doneTotal);

  // ③ 年份：复盘口径（basis 已在 fixture 里按 i%3 分布，做的都是 2024）
  const y1 = await readSelectCounts(p, '#yearFilter');
  console.log('  复盘态 年份:', JSON.stringify(y1));
  check('③ 复盘里年份合计 = 复盘池', sumVals(y1) === pool, sumVals(y1) + ' vs ' + pool);
  check('③ 复盘里 2024 年 = 复盘池（其余年份 0）',
    y1['2024'] === pool && Object.keys(y1).filter(k => k !== '2024').every(k => !y1[k]),
    JSON.stringify(y1));

  // ③b 状态下拉：只显示已做 = 池大小（其余状态是池的子集，必然 ≤ 池）
  const stTxt = await p.evaluate(() => {
    const s = document.getElementById('statusFilter');
    const o = s && [...s.options].find(x => x.value === 'answered');
    return o ? o.textContent : null;
  });
  check('③ 状态下拉「只显示已做」= 复盘池',
    !!stTxt && new RegExp('[(（]' + pool + '\\s*题[)）]').test(stTxt), stTxt);

  // ④ 地区：做的都是国考副省卷 ⇒ 国考 = 池，省考 = 0
  const pr1 = await readSelectCounts(p, '#provinceFilter');
  console.log('  复盘态 地区:', JSON.stringify(pr1));
  check('④ 复盘里「国考」= 复盘池', pr1['国考'] === pool, pr1['国考']);
  check('④ 复盘里「省考」= 0', (pr1['省考'] || 0) === 0, pr1['省考']);

  // ⑤ 模块条
  const mb1 = await readModuleBar(p);
  console.log('  复盘态 模块:', JSON.stringify(mb1));
  check('⑤ 复盘里模块计数合计 = 复盘池（不是全量）',
    sumVals(mb1) === pool && sumVals(mb1) < total, sumVals(mb1) + ' / 全量 ' + total);

  // ⑥ 三级（细分）题型下拉
  const sub1 = await readSelectCounts(p, '#subTypeFilter');
  const leaf1 = await readSelectCounts(p, '#leafTypeFilter');
  console.log('  复盘态 细分:', JSON.stringify(sub1), '更细:', JSON.stringify(leaf1));
  check('⑥ 复盘里细分题型计数合计 = 复盘池', sumVals(sub1) === pool, sumVals(sub1) + ' vs ' + pool);

  // ⑦ 复盘里手动选「只显示未做」：状态被吸收，池不塌
  // 1024 视口下筛选条可能是折叠 dock，先展开再操作下拉（纯操作步骤，不改断言口径）
  await p.evaluate(() => {
    if (document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open')) {
      const t = document.getElementById('fbDockToggle');
      if (t) t.click();
    }
  });
  await sleep(500);
  await p.selectOption('#statusFilter', 'unanswered');
  await sleep(1300);
  const poolU = await p.evaluate(() => reviewSession.keys.length);
  const y2 = await readSelectCounts(p, '#yearFilter');
  check('⑦ 复盘里「只显示未做」不把池清空', poolU === pool, poolU + ' vs ' + pool);
  check('⑦ 该状态下年份合计仍 = 复盘池', sumVals(y2) === pool, sumVals(y2) + ' vs ' + pool);
  check('⑦ 范围条给出「已忽略只显示未做」提示',
    await p.evaluate(() => {
      const n = document.querySelector('.review-scope .rs-note');
      return !!n && n.textContent.indexOf('忽略') >= 0;
    }), 'rs-note');

  // ⑨ 图标（在复盘渲染里检查）
  const icons = await p.evaluate(() => {
    const label = document.querySelector('.review-scope .rs-label');
    const src = document.querySelector('#content .question .q-title .q-source');
    const sbTitle = document.querySelector('.sidebar-review-title');
    const sbRow = document.querySelector('.sidebar-review-label');
    const hasSvg = el => !!(el && el.querySelector('svg.rv-ico'));
    const txt = el => (el ? el.textContent : '');
    return {
      scopeSvg: hasSvg(label), scopeTxt: txt(label),
      srcSvg: hasSvg(src), srcTxt: txt(src),
      sideSvg: hasSvg(sbTitle) && hasSvg(sbRow),
      sideTxt: txt(sbTitle) + '|' + txt(sbRow),
      emojiLeft: [txt(label), txt(src), txt(sbTitle), txt(sbRow)].join('').indexOf('🔄') >= 0
    };
  });
  console.log('  图标:', JSON.stringify(icons));
  check('⑨ 复盘范围条用 SVG 图标', icons.scopeSvg, icons.scopeTxt);
  check('⑨ 题头「复盘 · 来源」用 SVG 图标', icons.srcSvg, icons.srcTxt);
  check('⑨ 侧栏复盘统计 / 复盘池用 SVG 图标', icons.sideSvg, icons.sideTxt);
  check('⑨ 四处文本都不再含 🔄', icons.emojiLeft === false, icons.emojiLeft);

  // ⑧ 退出复盘 → 回到全量口径
  await p.click('#reviewEntryBtn');
  await sleep(1800);
  const y3 = await readSelectCounts(p, '#yearFilter');
  const mb3 = await readModuleBar(p);
  console.log('  退出后 年份:', JSON.stringify(y3), '模块:', JSON.stringify(mb3));
  check('⑧ 退出后年份合计回到全量', sumVals(y3) === total, sumVals(y3) + ' vs ' + total);
  check('⑧ 退出后模块合计回到全量', sumVals(mb3) === total, sumVals(mb3) + ' vs ' + total);
  check('⑧ 退出后状态回到进入前的值',
    await p.evaluate(() => filterState.status !== 'answered'), await p.evaluate(() => filterState.status));

  check('⑩ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
