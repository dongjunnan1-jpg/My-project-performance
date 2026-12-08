/**
 * 回归：错题永远不会从复盘池里掉出去 —— 2026-12-09
 *
 * 用户口径（原话）：「复盘里的题要全部是之前已做错的题目」（2026-12-09a），
 * 随后放宽为「复盘就是根据做过的题目，并与上方筛选联动」（2026-12-09b，见
 * tests/review-filter-link.check.js）。本文件守的是**不变的那一半**：
 *   错题（wrongSet）无论掌握度、是否到期、有没有复盘记录，都必须在池内，直到用户主动取消错题标记。
 * 旧实现只把「已建复盘记录 + nextReviewAt≤now」的题放进池，并且排除 mastery='mastered'，
 * 于是错题几百道、进去只有几道，答对几次之后更是永远看不到。
 *
 * 断言：
 *   ① 池包含 wrongSet 全集：已掌握的、未到期的、没有复盘记录的错题都要进池；
 *   ② 没做过、也不在错题集里的题不进池（reviewState 里有记录也一样）；
 *   ③ 按钮 / 侧栏的数字与进池题数一致；
 *   ④ 复盘答对后，该题仍在池中（wrongSet 未被改写）；
 *   ⑤ 排序：没复盘过的题在前，其余按上次复盘时间升序（最久没看的先）；
 *   ⑥ 退出复盘后普通题目列表恢复正常（不受复盘池影响）；
 *   ⑦ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-pool-all-wrong.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-pool-all-wrong-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达', '数量关系'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 40) pool.push(q); });
  });
  if (pool.length < 40) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘池全错题测试40题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘池全错题测试40题', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 40 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // 造数据：4 道错题（覆盖旧口径会排除的三种情形）+ 1 道非错题（带复盘记录）
  const seed = await p.evaluate(() => {
    const qs = getZoneQuestions('gk', '__all__');
    const now = Date.now();
    const mk = (extra) => Object.assign({
      attempts: 1, correctCount: 0, wrongCount: 1,
      reviewCount: 0, reviewCorrectCount: 0, reviewWrongCount: 0,
      streak: 0, mastery: 'learning', masterIntervalIdx: 0,
      lastReviewAt: null, nextReviewAt: now + 3 * 86400000, createdAt: now
    }, extra || {});

    const keys = [qs[0]._key, qs[1]._key, qs[2]._key, qs[3]._key];
    // ① 已掌握 + 未来到期（旧口径：永久排除）
    wrongSet['gk'][keys[0]] = true;
    reviewState['gk'][keys[0]] = mk({ mastery: 'mastered', reviewCount: 3, reviewCorrectCount: 3, streak: 3,
                                      lastReviewAt: now - 10 * 86400000, nextReviewAt: now + 30 * 86400000 });
    // ② 学习中 + 未来到期（旧口径：排除）
    wrongSet['gk'][keys[1]] = true;
    reviewState['gk'][keys[1]] = mk({ reviewCount: 1, reviewCorrectCount: 0, reviewWrongCount: 1,
                                      lastReviewAt: now - 5 * 86400000, nextReviewAt: now + 3 * 86400000 });
    // ③ 到期 + 从未复盘（旧口径：进池）
    wrongSet['gk'][keys[2]] = true;
    reviewState['gk'][keys[2]] = mk({ nextReviewAt: now - 60000 });
    // ④ 完全没有复盘记录（旧口径：排除）
    wrongSet['gk'][keys[3]] = true;

    // ⑤ 非错题，但 reviewState 里有记录（任何口径都不该进池）
    const notWrongKey = qs[10]._key;
    delete wrongSet['gk'][notWrongKey];
    reviewState['gk'][notWrongKey] = mk({});

    return { keys, notWrongKey, pool: buildReviewPool('gk') };
  });

  check('① 池包含错题全集（4 题，且此时没有别的已做过的题）', seed.pool.length === 4, seed.pool.length);
  check('① 已掌握（mastered）错题在池内', seed.pool.indexOf(seed.keys[0]) >= 0);
  check('① 未到期（learning）错题在池内', seed.pool.indexOf(seed.keys[1]) >= 0);
  check('① 无复盘记录的错题在池内', seed.pool.indexOf(seed.keys[3]) >= 0);
  check('② 没做过且不在错题集里的题不进池', seed.pool.indexOf(seed.notWrongKey) < 0);

  // 按钮数字与侧栏数字必须与池一致
  await p.evaluate(() => renderReviewStats());
  await sleep(200);
  const nums = await p.evaluate(() => ({
    btn: document.getElementById('reviewDueCount') ? document.getElementById('reviewDueCount').textContent : null,
    side: document.getElementById('sidebarReviewDue') ? document.getElementById('sidebarReviewDue').textContent : null
  }));
  check('③ 按钮数字 = 池大小', nums.btn === '4', JSON.stringify(nums));
  check('③ 侧栏「待复盘」= 池大小', nums.side === '4', JSON.stringify(nums));

  // 进入复盘
  await p.evaluate(() => startReview());
  await sleep(900);
  const total = await p.evaluate(() => document.querySelectorAll('#content .question').length);
  check('③ 进入复盘后题卡数 = 4', total === 4, total);

  const order = await p.evaluate(() => [...document.querySelectorAll('#content .question')].map(el => el.id.replace(/^q-/, '')));
  check('⑤ 从未复盘的题排最前', order.indexOf(seed.keys[2]) < order.indexOf(seed.keys[0]) && order.indexOf(seed.keys[3]) < order.indexOf(seed.keys[0]),
        JSON.stringify(order.map(k => seed.keys.indexOf(k) >= 0 ? 'K' + seed.keys.indexOf(k) : 'other')));
  check('⑤ 已复盘的按上次复盘时间升序（久未看的在前）', order.indexOf(seed.keys[0]) < order.indexOf(seed.keys[1]));

  // ④ 答对一题 → 仍在池、仍显示
  const answerKey = seed.keys[2];
  const clicked = await p.evaluate((key) => {
    const item = filteredQuestions.find(q => q._key === key);
    if (!item) return null;
    const correct = normalizeAnswerLetters(getCorrectLetter(item));
    if (correct.length !== 1) return null;   // 多选题跳过（本用例取单选）
    const el = document.getElementById('q-' + key);
    const opt = el && el.querySelector('.q-options .option[data-letter="' + correct[0] + '"]');
    if (!opt) return null;
    opt.click();
    return correct[0];
  }, answerKey);
  await sleep(900);

  const afterAnswer = await p.evaluate((key) => ({
    pool: buildReviewPool('gk').length,
    stillInPool: buildReviewPool('gk').indexOf(key) >= 0,
    keys: reviewSession ? reviewSession.keys.slice() : [],
    inSession: reviewSession ? reviewSession.keys.indexOf(key) >= 0 : false,
    wrongStill: !!wrongSet['gk'][key],
    verdict: (document.querySelector('#q-' + key + ' .q-verdict') || {}).textContent || ''
  }), answerKey);

  check('④ 答对后仍留在错题记录（wrongSet）', afterAnswer.wrongStill === true);
  check('④ 答对后仍在复盘池（重新计算）', afterAnswer.pool === 4 && afterAnswer.stillInPool === true, JSON.stringify({ pool: afterAnswer.pool, in: afterAnswer.stillInPool }));
  check('④ 答对后仍在本次复盘列表', afterAnswer.inSession === true);
  check('④ 答对当场显示「回答正确」', /回答正确/.test(afterAnswer.verdict), JSON.stringify(afterAnswer.verdict.slice(0, 40)));

  // 退出→再进入，题数不变
  await p.evaluate(() => exitReview());
  await sleep(600);
  await p.evaluate(() => startReview());
  await sleep(900);
  const total2 = await p.evaluate(() => document.querySelectorAll('#content .question').length);
  const inSession2 = await p.evaluate((key) => reviewSession.keys.indexOf(key) >= 0, answerKey);
  check('④ 重新进入复盘后题数仍为 4', total2 === 4, total2);
  check('④ 重新进入后答对的题仍在列表', inSession2 === true);

  // ⑥ 退出复盘后普通列表恢复
  await p.evaluate(() => exitReview());
  await sleep(800);
  const normal = await p.evaluate(() => ({
    mode: !!reviewMode,
    total: filteredQuestions.length,
    cards: document.querySelectorAll('#content .question').length
  }));
  check('⑥ 退出复盘后回到普通列表', normal.mode === false && normal.total >= 40, JSON.stringify(normal));

  check('⑦ 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
