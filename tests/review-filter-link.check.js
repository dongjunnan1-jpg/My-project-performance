/**
 * 回归：复盘模式与上方筛选联动 —— 2026-12-09b
 *
 * 用户口径（原话）：「进入复盘的时候，上面那个筛选没有与它进行联动……复盘不要只显示错题了。
 *                    复盘就是根据做过的题目，然后可以与这个筛选进行联动。」
 *
 * 新定义：复盘池 = 已做过的题（做对做错都收）∩ 当前筛选条件。
 *
 * 断言：
 *   ① 默认筛选下，池 = 已做过的题（含做对的题），未做过的题不进池；
 *   ② 复盘范围条出现，标出「已做过 N 题」；
 *   ③ 年份 / 模块 / 状态 / 搜索任一变化后，池按新条件重建，**复盘模式不退出**；
 *   ④ 状态「只显示未做」在复盘里被忽略（否则与「只做过」互斥必然是 0 题），并给出提示；
 *   ⑤ 「清空筛选」后池回到全部已做过的题；
 *   ⑥ 退出复盘后普通列表恢复，筛选状态保留；
 *   ⑦ 侧栏「待复盘」数字 = 池大小；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-filter-link.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-filter-link-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 夹具：4 个模块 × 10 题；每个模块内前 5 题标 2023 年、后 5 题标 2024 年（年份由 source 提取） */
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const mods = ['判断推理', '常识判断', '言语理解与表达', '数量关系'];
  const out = [];
  mods.forEach(mod => {
    (by[mod] || []).slice(0, 10).forEach((q, i) => {
      const c = JSON.parse(JSON.stringify(q));
      const year = i < 5 ? 2023 : 2024;
      c.source = year + '年国家公务员录用考试《行测》（副省）第' + (out.length + 1) + '题';
      c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
      out.push(c);
    });
  });
  if (out.length < 40) return null;
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘联动测试40题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘联动测试40题', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 40 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  const dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  /* 造「做过的题」：前 20 题作答（0-9 做对、10-19 做错并进错题集），后 20 题不答。
     同时写进 file.answered，模拟真实落盘路径（避免后续缓存刷新把伪造的作答态冲掉）。 */
  const seed = await p.evaluate(() => {
    const qs = getZoneQuestions('gk', '__all__');
    const put = (q, val) => {
      q._answered = val;
      const f = db['gk'][q._fileId];
      if (f) { f.answered = f.answered || {}; f.answered[q._key] = val; }
    };
    const lettersOf = q => normalizeAnswerLetters(getCorrectLetter(q));
    const wrongKeys = [];
    qs.forEach((q, i) => {
      if (i >= 20) return;
      const corr = lettersOf(q);
      if (i < 10) { put(q, corr.join('')); return; }
      const opts = (getOptions(q) || []).map((_, j) => String.fromCharCode(65 + j));
      const bad = opts.find(l => corr.indexOf(l) < 0) || 'A';
      put(q, bad);
      wrongSet['gk'][q._key] = true;
      wrongKeys.push(q._key);
    });
    markAnswersDirty();   /* 与真实做题同语义：作答落盘后让派生缓存了解析题进度（复盘池缓存也看这个戳） */
    return { done: 20, wrong: wrongKeys.length, pool: buildReviewPool('gk').length };
  });
  check('① 池 = 已做过的题（20 题）', seed.pool === 20, JSON.stringify(seed));
  check('① 做错的题也进池（不是只收错题）', seed.wrong === 10 && seed.pool === 20);

  const poolInfo = () => p.evaluate(() => ({
    mode: !!reviewMode,
    keys: reviewSession ? reviewSession.keys.slice() : [],
    cards: document.querySelectorAll('#content .question').length,
    meta: (document.getElementById('pageMeta') || {}).textContent || '',
    side: (document.getElementById('sidebarReviewDue') || {}).textContent,
    scope: !!document.querySelector('#content .review-scope'),
    chips: [...document.querySelectorAll('#content .review-scope .rs-chip')].map(e => e.textContent.trim()),
    note: [...document.querySelectorAll('#content .review-scope .rs-note')].map(e => e.textContent.trim())
  }));
  /* 期望集合：用 App 自己的谓词算，验证的是「筛选有没有被复盘采纳」，不是重算一遍谓词 */
  const expectKeys = (expr) => p.evaluate((code) => {
    const fn = new Function('q', 'byKey', 'return (' + code + ');');
    const qs = getZoneQuestions('gk', '__all__');
    const byKey = {}; qs.forEach(q => { byKey[q._key] = q; });
    return qs.filter(q => fn(q, byKey)).map(q => q._key);
  }, expr);
  const sameSet = (a, b) => a.length === b.length && a.slice().sort().join('|') === b.slice().sort().join('|');

  await p.evaluate(() => startReview());
  await sleep(900);
  let s = await poolInfo();
  check('① 进入复盘后池 = 20', s.mode === true && s.keys.length === 20, JSON.stringify({ mode: s.mode, n: s.keys.length }));
  check('① 未做过的题不进池', await p.evaluate(() => {
    const un = getZoneQuestions('gk', '__all__').filter(q => q._answered === undefined || q._answered === null).map(q => q._key);
    const pool = reviewSession.keys;
    return un.every(k => pool.indexOf(k) < 0);
  }));
  check('② 复盘范围条出现', s.scope === true);
  check('② 范围条标出「已做过 20 题」', s.chips.some(t => t.indexOf('已做过 20 题') >= 0), JSON.stringify(s.chips));
  const sideN = await p.evaluate(() => { renderReviewStats(); return (document.getElementById('sidebarReviewDue') || {}).textContent; });
  check('⑦ 侧栏「待复盘」= 池大小', String(sideN) === '20', sideN);

  /* 每个维度都从「干净筛选」开始，避免上一步残留条件污染期望值 */
  const clearAll = async () => {
    await p.evaluate(() => clearFilters());
    await sleep(700);
  };

  // ③ 年份筛选：只留 2023 年做过的题
  await clearAll();
  await p.evaluate(() => { filterState.year = '2023'; currentPage = 1; saveView(); renderAll(); });
  await sleep(900);
  s = await poolInfo();
  let exp = await expectKeys("(q._answered!==undefined&&q._answered!==null) && qzYears(q).indexOf('|2023年')>=0");
  check('③ 年份筛选后池 = 2023 年做过的题', sameSet(s.keys, exp), JSON.stringify({ pool: s.keys.length, exp: exp.length }));
  check('③ 筛选变化后仍在复盘模式', s.mode === true);
  check('③ 范围条出现年份胶囊', s.chips.some(t => t.indexOf('2023') >= 0), JSON.stringify(s.chips));
  check('③ 页码文案同步池大小', s.meta.indexOf('已做过 ' + s.keys.length + ' 题') >= 0, s.meta);

  // ③ 模块筛选（点真实模块按钮）
  await clearAll();
  const mod = await p.evaluate(() => {
    const btn = [...document.querySelectorAll('.module-btn')].find(b => b.dataset.module && b.dataset.module !== 'all');
    if (!btn) return null;
    btn.click();
    return btn.dataset.module;
  });
  await sleep(900);
  s = await poolInfo();
  exp = await expectKeys("(q._answered!==undefined&&q._answered!==null) && qzModuleOfBar(q)===normalizeModuleName(" + JSON.stringify(mod) + ")");
  check('③ 模块按钮筛选生效（' + mod + '）', mod !== null && sameSet(s.keys, exp), JSON.stringify({ pool: s.keys.length, exp: exp.length }));
  check('③ 模块筛选后仍在复盘模式', s.mode === true);

  // ③ 搜索
  await clearAll();
  const kw = await p.evaluate(() => {
    const q = getZoneQuestions('gk', '__all__').find(q => q._answered !== undefined && q._answered !== null);
    return String(q.content || '').replace(/[^\u4e00-\u9fa5]/g, '').slice(0, 4) || '人';
  });
  await p.evaluate((k) => { filterState.search = k; currentPage = 1; saveView(); renderAll(); }, kw);
  await sleep(900);
  s = await poolInfo();
  exp = await expectKeys("(q._answered!==undefined&&q._answered!==null) && getZoneSearchText(q).indexOf(normalizeSearchText(" + JSON.stringify(kw) + "))>=0");
  check('③ 搜索生效（关键词「' + kw + '」）', sameSet(s.keys, exp), JSON.stringify({ pool: s.keys.length, exp: exp.length }));

  // ③ 状态筛选（真实下拉 change）：只显示做对
  await clearAll();
  await p.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    sel.value = 'correct';
    sel.dispatchEvent(new Event('change'));
  });
  await sleep(900);
  s = await poolInfo();
  exp = await expectKeys("(q._answered!==undefined&&q._answered!==null) && isAnsweredCorrect(q)===true");
  check('③ 状态「只显示做对」联动（' + exp.length + ' 题）', sameSet(s.keys, exp), JSON.stringify({ pool: s.keys.length, exp: exp.length }));
  check('③ 做对的题确实进了复盘（≥10 题）', exp.length >= 10 && s.keys.length === exp.length, exp.length);

  // ③ 状态：只显示错题
  await p.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    sel.value = 'wrong';
    sel.dispatchEvent(new Event('change'));
  });
  await sleep(900);
  s = await poolInfo();
  exp = await expectKeys("(q._answered!==undefined&&q._answered!==null) && isAnsweredCorrect(q)===false");
  check('③ 状态「只显示错题」联动', sameSet(s.keys, exp), JSON.stringify({ pool: s.keys.length, exp: exp.length }));

  // ④「只显示未做」在复盘里被忽略
  await p.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    sel.value = 'unanswered';
    sel.dispatchEvent(new Event('change'));
  });
  await sleep(900);
  s = await poolInfo();
  check('④「只显示未做」不把复盘池清空（仍 20 题）', s.keys.length === 20, s.keys.length);
  check('④ 范围条给出「已忽略」提示', s.note.some(t => t.indexOf('已忽略') >= 0), JSON.stringify(s.note));

  // ⑤ 清空筛选（点范围条按钮）
  await p.evaluate(() => {
    const btn = document.querySelector('#content .review-scope .rs-clear');
    if (btn) btn.click();
  });
  await sleep(900);
  s = await poolInfo();
  check('⑤ 清空筛选后池回到全部做过的题（20）', s.keys.length === 20 && s.mode === true, JSON.stringify({ n: s.keys.length, mode: s.mode }));
  check('⑤ 清空筛选后范围条不再显示「已忽略」', s.note.length === 0, JSON.stringify(s.note));

  // ⑥ 退出复盘：普通列表恢复，筛选保留
  await p.evaluate(() => { filterState.year = '2023'; currentPage = 1; saveView(); renderAll(); });
  await sleep(600);
  await p.evaluate(() => exitReview());
  await sleep(900);
  const normal = await p.evaluate(() => ({
    mode: !!reviewMode,
    total: filteredQuestions.length,
    year: filterState.year,
    scopeLeft: document.querySelectorAll('#content .review-scope').length
  }));
  check('⑥ 退出复盘后回到普通列表', normal.mode === false && normal.total > 0, JSON.stringify(normal));
  check('⑥ 退出后筛选状态保留（2023）', normal.year === '2023', normal.year);
  check('⑥ 退出后不残留复盘范围条', normal.scopeLeft === 0, normal.scopeLeft);

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.join(' | '));
  check('⑧ 全程无意外弹窗', dialogs.length === 0, JSON.stringify(dialogs));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
