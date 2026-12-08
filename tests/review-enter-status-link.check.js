/**
 * 回归：复盘 ↔ 状态筛选联动（进复盘自动「只显示已做」，退出还原）+ 复盘结果卡紧凑化 —— 2026-12-09e
 *
 * 用户诉求原文（节选）：
 *   ①「本次复盘这个块儿太占地方了，缩小一点」；
 *   ②「记录复盘的时候自动筛选就显示……就是只显示已做。当我退出复盘的时候，它就又回到之前是未做」。
 *
 * 实现口径：
 *   · startReview() 把 filterState.status 切成 'answered' 并同步状态下拉；原值记进
 *     reviewSession.prevStatus，exitReview() 原样还原。复盘池本身走 ignoreStatus，池内容不受影响。
 *   · reviewScopeChips() 不再把 'answered' 当成一条「只显示已做」胶囊（与「已做过 N 题」重复）；
 *     范围条的「清空筛选」也不因为内建的 answered 而常驻。
 *   · 复盘结果卡由 5 行明细表改成 1 行胶囊（标题 + 复盘次数 + 答对/答错 + 掌握状态 + 下次复习）。
 *
 * 断言：
 *   ① 筛选状态设为「只显示未做」时，列表里没有已做过的题；
 *   ② 点「今日复盘」后：状态下拉变成「只显示已做」，filterState.status === 'answered'；
 *   ③ 复盘池 = 已做过的题（此场景 2 题），与状态维度无关；
 *   ④ 范围条不出现「只显示已做」胶囊；
 *   ⑤ 复盘里作答后结果卡高度 ≤ 60px（原版约 200px），仍是单块一行胶囊；
 *   ⑥ 退出复盘后状态下拉还原成「只显示未做」，列表回到「只剩未做」；
 *   ⑦ 再次进入 → 仍自动切成「只显示已做」（不是只在第一次生效）；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/review-enter-status-link.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'review-enter-status-test');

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
  ['判断推理', '常识判断', '言语理解与表达'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 20) pool.push(q); });
  });
  if (pool.length < 10) return null;
  const out = pool.slice(0, 10).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_复盘状态联动10题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_复盘状态联动10题', questionCount: out.length, questions: out }));
  return file;
}

const statusState = p => p.evaluate(() => {
  const s = document.getElementById('statusFilter');
  const opt = s && s.options[s.selectedIndex];
  return { value: s ? s.value : null, label: opt ? opt.textContent : null, state: filterState.status };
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
  await sleep(1000);

  // 先做 2 题（走真实选项点击）
  await p.evaluate(() => {
    [...document.querySelectorAll('#content .question')].slice(0, 2).forEach(c => {
      const o = c.querySelector('.q-options .option'); if (o) o.click();
    });
  });
  await sleep(900);

  // ① 状态设成「只显示未做」
  await p.selectOption('#statusFilter', 'unanswered');
  await sleep(900);
  let st = await statusState(p);
  let shown = await p.evaluate(() => filteredQuestions.length);
  const answeredFlagged = await p.evaluate(() => filteredQuestions.filter(q => q._answered !== undefined && q._answered !== null).length);
  check('① 状态=只显示未做 已生效', st.value === 'unanswered' && st.label.indexOf('只显示未做') >= 0, st.label);
  check('① 列表里没有已做过的题', shown === 8 && answeredFlagged === 0, shown + ' 题 / 已做 ' + answeredFlagged);

  // ② 进复盘
  await p.click('#reviewEntryBtn');
  await sleep(1200);
  st = await statusState(p);
  check('② 进复盘后状态下拉变成「只显示已做」', st.value === 'answered' && st.label.indexOf('只显示已做') >= 0,
    st.value + ' / ' + st.label);
  check('② filterState.status === answered', st.state === 'answered', st.state);

  // ③ 池 = 已做过的题
  const pool = await p.evaluate(() => reviewSession.keys.length);
  const doneTotal = await p.evaluate(() => getZoneQuestions(activeZone, '__all__').filter(q =>
    (q._answered !== undefined && q._answered !== null) || !!(wrongSet[activeZone] && wrongSet[activeZone][q._key])).length);
  check('③ 复盘池 = 已做过的题数（2）', pool === doneTotal && pool === 2, pool + ' vs ' + doneTotal);

  // ④ 范围条不出现「只显示已做」胶囊
  const scope = await p.evaluate(() => {
    const bar = document.querySelector('.review-scope');
    return bar ? { text: bar.textContent, chips: [...bar.querySelectorAll('.rs-chip')].map(x => x.textContent) } : null;
  });
  check('④ 范围条存在且有「已做过 N 题」', !!scope && scope.text.indexOf('已做过') >= 0, scope && scope.text.slice(0, 80));
  check('④ 范围条没有重复的「只显示已做」胶囊',
    !!scope && scope.chips.every(t => t.indexOf('只显示已做') < 0), scope && JSON.stringify(scope.chips));

  // ⑤ 复盘结果卡紧凑度
  await p.evaluate(() => {
    const card = document.querySelector('#content .question');
    const opt = card && card.querySelector('.q-options .option');
    if (opt) opt.click();
  });
  await sleep(900);
  const card = await p.evaluate(() => {
    const el = document.querySelector('.review-result-card');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      h: Math.round(r.height), w: Math.round(r.width),
      stats: el.querySelectorAll('.rr-stat').length,
      text: el.textContent,
      overflowX: el.scrollWidth > el.clientWidth + 1
    };
  });
  console.log('  结果卡:', JSON.stringify(card));
  check('⑤ 结果卡高度 ≤ 60px（原版约 200px）', !!card && card.h > 0 && card.h <= 60, card && card.h);
  check('⑤ 结果卡是单行胶囊（≥3 个 rr-stat）', !!card && card.stats >= 3, card && card.stats);
  check('⑤ 结果卡没有横向溢出', !!card && card.overflowX === false, card && card.overflowX);
  check('⑤ 结果卡保留关键信息（次数 / 答对 / 答错 / 下次复习）',
    !!card && /复盘\s*\d+\s*次/.test(card.text) && card.text.indexOf('答对') >= 0
      && card.text.indexOf('答错') >= 0 && card.text.indexOf('下次复习') >= 0, card && card.text);

  // ⑥ 退出复盘 → 还原「只显示未做」
  await p.click('#reviewEntryBtn');
  await sleep(1400);
  st = await statusState(p);
  shown = await p.evaluate(() => filteredQuestions.length);
  const shownAnswered = await p.evaluate(() => filteredQuestions.filter(q => q._answered !== undefined && q._answered !== null).length);
  check('⑥ 退出后状态下拉还原成「只显示未做」', st.value === 'unanswered' && st.label.indexOf('只显示未做') >= 0,
    st.value + ' / ' + st.label);
  check('⑥ 退出后列表回到只剩未做（8 题、0 道已做）', shown === 8 && shownAnswered === 0, shown + ' / 已做 ' + shownAnswered);

  // ⑦ 再次进入仍然自动切换
  await p.click('#reviewEntryBtn');
  await sleep(1200);
  st = await statusState(p);
  const pool2 = await p.evaluate(() => reviewSession.keys.length);
  check('⑦ 二次进入仍自动「只显示已做」', st.value === 'answered', st.value);
  check('⑦ 二次进入池仍为 2 题', pool2 === 2, pool2);
  await p.click('#reviewEntryBtn');
  await sleep(1300);
  st = await statusState(p);
  check('⑦ 二次退出仍还原「只显示未做」', st.value === 'unanswered', st.value);

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
