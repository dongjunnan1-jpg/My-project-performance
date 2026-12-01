/**
 * 回归：模考分区的来源必须精确到「卷别」—— 2026-11-26
 *
 * 用户问题：题库里「模考 2027年合集」的原始来源是
 *   「2027年国考第四十三季行测模考大赛（地市级）第106题」
 * 但来源面板只显示「2027年国考第四十三季行测模考大赛」，
 * （地市级）/（副省级）/（行政执法类）/（四川卷）… 全被合并成一个来源。
 *
 * 根因：两处清洗函数对 mk 分区都执行了 `replace(/[（(][^）)]*[）)]/, '')`：
 *   · renderAll 里的 cleanSrc（喂 window.sourceValues）
 *   · cleanFacetSource（喂 window._sourceCount）
 * 它们把第一个括号整段删掉，于是 7956 题只剩 89 个来源（平均 89 题一个），
 * 同时让 sourceMatchesProvince 的 /（江苏/、/（深圳/、/（新疆/ 判断失效。
 *
 * 断言：
 *   ① mk 分区 6 个不同卷别 → 6 个不同来源，且都保留括号；
 *   ② 不再出现剥括号后的「…模考大赛」这种写法；
 *   ③ _sourceCount 与 sourceValues 口径一致（面板能列出全部 6 条）；
 *   ④ 面板选中「（地市级）」→ 只剩 1 题，且就是第 106 题；
 *   ⑤ 省份联动恢复：江苏 → 只匹配（江苏B卷）；
 *   ⑥ 老存档里的旧写法（无括号）会被自动重置为「全部来源」，不会筛出 0 题；
 *   ⑦ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-mk-precise.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'source-mk-precise-test');

const SRC_LIST = [
  '2027年国考第四十三季行测模考大赛（地市级）第106题',
  '2027年国考第四十三季行测模考大赛（副省级）第107题',
  '2027年国考第四十三季行测模考大赛（行政执法类）第108题',
  '2026下半年省考第三十六季行测模考大赛（四川卷）第1题',
  '2026下半年省考第三十六季行测模考大赛（广东卷）第2题',
  '2026下半年省考第三十六季行测模考大赛（江苏B卷）第6题'
];
const EXPECT = [
  '2027年国考第四十三季行测模考大赛（地市级）',
  '2027年国考第四十三季行测模考大赛（副省级）',
  '2027年国考第四十三季行测模考大赛（行政执法类）',
  '2026下半年省考第三十六季行测模考大赛（四川卷）',
  '2026下半年省考第三十六季行测模考大赛（广东卷）',
  '2026下半年省考第三十六季行测模考大赛（江苏B卷）'
];

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const pool = src.questions.filter(q => q.bigCategory === '判断推理').slice(0, SRC_LIST.length);
  if (pool.length < SRC_LIST.length) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = SRC_LIST[i];
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, 'mk_卷别测试.json');
  fs.writeFileSync(file, JSON.stringify({ name: 'mk_卷别测试', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.evaluate(() => switchZone('mk'));
  await sleep(800);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    if (await p.evaluate(n => getZoneQuestions('mk', '__all__').length >= n, SRC_LIST.length)) break;
  }
  await p.evaluate(() => switchZone('mk'));
  await sleep(1200);

  const state = await p.evaluate(() => ({
    zone: activeZone,
    n: getZoneQuestions('mk', '__all__').length,
    values: (window.sourceValues || []).slice(),
    counts: Object.assign({}, window._sourceCount || {})
  }));
  console.log('  来源:', JSON.stringify(state.values));
  console.log('  计数:', JSON.stringify(state.counts));

  // ① 6 个不同卷别 = 6 个来源，都带括号
  check('① 来源数量为 6（卷别不再合并）', state.values.length === 6, state.values.length);
  check('① 每个来源都保留卷别括号', state.values.every(v => /（[^）]+）$/.test(v)),
    JSON.stringify(state.values));
  check('① 含（地市级）与（副省级）两条独立项',
    state.values.includes(EXPECT[0]) && state.values.includes(EXPECT[1]));

  // ② 不出现剥括号后的写法
  const stripped = '2027年国考第四十三季行测模考大赛';
  check('② 不含剥括号后的合并来源', !state.values.includes(stripped), stripped);

  // ③ 两套口径一致（面板能列出全部）
  check('③ _sourceCount 与 sourceValues 键一致',
    Object.keys(state.counts).length === 6 && state.values.every(v => state.counts[v] === 1),
    Object.keys(state.counts).length);

  // ④ 面板选中（地市级）
  await p.evaluate(() => document.getElementById('sourceFilter').scrollIntoView({ block: 'center' }));
  await sleep(250);
  const c = await p.evaluate(() => {
    const r = document.getElementById('sourceFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c.x, c.y);
  await sleep(500);
  const opts = await p.evaluate(() => [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')]
    .map(o => ({ v: o.getAttribute('data-v'), t: o.textContent })));
  console.log('  面板:', JSON.stringify(opts.map(o => o.t)));
  check('④ 面板列出全部 6 条（含「全部来源」共 7 项）', opts.length === 7, opts.length);
  check('④ 面板文字带完整卷别', opts.some(o => o.t.indexOf('（地市级）') > -1));

  const pick = await p.evaluate(() => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')]
      .find(x => (x.getAttribute('data-v') || '').indexOf('（地市级）') > -1);
    if (!o) return null;
    const r = o.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  check('④ 找到（地市级）选项', !!pick);
  await p.mouse.click(pick.x, pick.y);
  await sleep(500);
  const after = await p.evaluate(() => ({
    src: filterState.source,
    val: document.getElementById('sourceFilter').value,
    n: filteredQuestions.length,
    firstSource: filteredQuestions[0] ? filteredQuestions[0].source : null
  }));
  console.log('  选中后:', JSON.stringify(after));
  check('④ 选中（地市级）后只剩 1 题', after.n === 1, after.n);
  check('④ 剩下那题来源是第 106 题', String(after.firstSource).indexOf('第106题') > -1, after.firstSource);
  check('④ 筛选格显示带卷别的来源', after.val === EXPECT[0], after.val);

  // ⑤ 省份联动
  const prov = await p.evaluate(() => ({
    js: sourceMatchesProvince('2026下半年省考第三十六季行测模考大赛（江苏B卷）', '江苏'),
    sc: sourceMatchesProvince('2026下半年省考第三十六季行测模考大赛（四川卷）', '江苏'),
    gk: sourceMatchesProvince('2027年国考第四十三季行测模考大赛（地市级）', '国考'),
    gk2: sourceMatchesProvince('2026下半年省考第三十六季行测模考大赛（广东卷）', '国考')
  }));
  console.log('  省份匹配:', JSON.stringify(prov));
  check('⑤ 江苏只匹配（江苏B卷）', prov.js === true && prov.sc === false);
  check('⑤ 国考匹配（地市级）而不匹配外省卷', prov.gk === true && prov.gk2 === false);

  // ⑥ 老存档旧值兜底
  /* [FEATURE 2026-12-01] 来源改多选后兜底口径变为「包含匹配」：
     旧写法「…模考大赛」是真实卷名的前缀 → 仍能匹配到题 → 保留（筛得更宽，不是坏状态）；
     只有连包含都命中不了的 token（如拼错的旧口径）才被重置为 all。 */
  const reset = await p.evaluate(() => {
    filterState.source = '2027年国考第四十三季行测模考大赛';   /* 剥括号的旧写法 */
    document.getElementById('sourceFilter').value = filterState.source;
    renderAll();
    return {
      src: filterState.source,
      val: document.getElementById('sourceFilter').value,
      n: getFiltered().length
    };
  });
  await sleep(600);
  console.log('  旧值兜底:', JSON.stringify(reset));
  check('⑥ 前缀旧写法保留（包含匹配仍能筛出题）',
    reset.src === '2027年国考第四十三季行测模考大赛' && reset.n > 0, JSON.stringify(reset));
  const dead = await p.evaluate(() => {
    filterState.source = '彻底不存在的来源xyz';
    document.getElementById('sourceFilter').value = filterState.source;
    renderAll();
    return {
      src: filterState.source,
      val: document.getElementById('sourceFilter').value
    };
  });
  await sleep(600);
  console.log('  死值兜底:', JSON.stringify(dead));
  check('⑥ 连包含都命不中的旧值被重置为全部', dead.src === 'all', dead.src);
  check('⑥ 筛选格同步清空', dead.val === '', JSON.stringify(dead.val));

  // ⑦ 无报错
  check('⑦ 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-模考来源-精确卷别.png') });
  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
