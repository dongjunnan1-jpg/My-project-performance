/**
 * 回归：每日刷题改为轻量目标 5 题 + 超常完成倍数鼓励（2026-12-15）
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/daily-goal-boost.check.js
 */
const { chromium } = require('playwright');
const path = require('path');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 90_000 });
  await page.waitForFunction(() => typeof loadDaily === 'function' && typeof renderProgressPanel === 'function', { timeout: 30_000 });
  await new Promise(r => setTimeout(r, 1500));

  // ① 空库：默认 5，页面显示 0 / 5、还差 5 题、输入框 5
  const r1 = await page.evaluate(async () => {
    daily = { date: '', count: 0, goal: 5 };
    await loadDaily();
    renderProgressPanel();
    return {
      goal: daily.goal,
      count: document.getElementById('dailyCount').textContent.trim(),
      goalText: document.getElementById('dailyGoal').textContent.trim(),
      input: document.getElementById('dailyGoalInput').value,
      status: document.getElementById('dailyStatus').textContent.trim(),
      boostCls: document.getElementById('dailyStatus').classList.contains('daily-boost'),
      cardCls: document.querySelector('#progressPanel .pp-card').className,
    };
  });
  check('① 空库默认目标 5', r1.goal === 5, JSON.stringify(r1));
  check('① 页面显示「0 / 5」「还差 5 题」、输入框 5', r1.count === '0' && r1.goalText === '5' && r1.input === '5' && r1.status === '还差 5 题', JSON.stringify(r1));
  check('① 未达标时不显示鼓励语/无高亮类', !r1.boostCls && !/daily-boosted/.test(r1.cardCls), r1.cardCls);

  // ② 旧库存量 240（无 _g5）：一次性迁移为 5，且保留已完成题数；手改 240 后不再被迁回
  const r2 = await page.evaluate(async () => {
    await idbSet('daily', { date: todayStr(), count: 3, goal: 240 });
    daily = null;
    await loadDaily();
    renderProgressPanel();
    const migrated = { goal: daily.goal, count: daily.count, flag: daily._g5, status: document.getElementById('dailyStatus').textContent.trim() };
    setDailyGoal(240);
    daily = null;
    await loadDaily();
    return { migrated, manual240: daily.goal };
  });
  check('② 旧库 240 自动迁到 5 且题数保留、显示还差 2 题', r2.migrated.goal === 5 && r2.migrated.count === 3 && r2.migrated.flag === 1 && r2.migrated.status === '还差 2 题', JSON.stringify(r2.migrated));
  check('② 迁移后手动设 240 不再被覆盖', r2.manual240 === 240, String(r2.manual240));

  // ③ 非法输入回退 5
  const r3 = await page.evaluate(() => { setDailyGoal('abc'); return daily.goal; });
  check('③ 非法输入回退 5', r3 === 5, String(r3));

  // ④ 达标与倍数鼓励文案
  const r4 = await page.evaluate(() => {
    setDailyGoal(5);
    const snap = c => {
      daily.count = c; renderProgressPanel();
      const ds = document.getElementById('dailyStatus');
      const card = document.querySelector('#progressPanel .pp-card');
      return { status: ds.textContent.trim().replace(/^(?:🎉|🔥|🚀)\s*/, ''), boostCls: ds.classList.contains('daily-boost'), cardCls: card.classList.contains('daily-boosted'), statusDisplay: getComputedStyle(ds).display, widthFrac: Math.round(ds.getBoundingClientRect().width / card.getBoundingClientRect().width * 100) };
    };
    const below = [4, 1, 0].map(c => ({ c, ...snap(c) }));
    const a5 = snap(5), a6 = snap(6), a7 = snap(7), a10 = snap(10), a13 = snap(13), a15 = snap(15), a20 = snap(20);
    // 目标调高到 10：完成 5 题还没达标，完成 10 题才 2 倍
    setDailyGoal(10);
    const g10_5 = snap(5), g10_10 = snap(10);
    // 目标调低到 3：完成 3 题达标，不夸大倍数
    setDailyGoal(3);
    const g3_3 = snap(3);
    setDailyGoal(5);
    return { below, a5, a6, a7, a10, a13, a15, a20, g10_5, g10_10, g3_3 };
  });
  check('④ 未达标：依次显示还差 1/4/5 题，无鼓励语', r4.below[0].status === '还差 1 题' && r4.below[1].status === '还差 4 题' && r4.below[2].status === '还差 5 题' && r4.below.every(x => !x.boostCls), JSON.stringify(r4.below.map(x => x.status)));
  check('④ 完成 5 题：达标 1 倍档文案（含 5 题、1 倍/达成语义）', /5 题/.test(r4.a5.status) && /1 倍|目标达成|达标|完成目标|目标到手/.test(r4.a5.status) && r4.a5.boostCls && r4.a5.cardCls, r4.a5.status);
  check('④ 完成 10 题：2 倍档文案（含 10 题、2 倍）', /10 题/.test(r4.a10.status) && /2 倍/.test(r4.a10.status), r4.a10.status);
  check('④ 完成 15 题：超常档文案（含 15 题、3 倍）', /15 题/.test(r4.a15.status) && /3 倍/.test(r4.a15.status), r4.a15.status);
  check('④ 完成 6/7/13/20 题：倍数 1.2 / 1.4 / 2.6 / 4 正确', /1\.2 倍/.test(r4.a6.status) && /1\.4 倍/.test(r4.a7.status) && /2\.6 倍/.test(r4.a13.status) && /的 4 倍/.test(r4.a20.status), [r4.a6.status, r4.a7.status, r4.a13.status, r4.a20.status].join(' || '));
  check('④ 鼓励语是显眼通栏块（占卡片宽度 ≥ 90%）', r4.a10.boostCls && r4.a10.statusDisplay === 'block' && r4.a10.widthFrac >= 90, r4.a10.widthFrac + '%');
  check('④ 目标调到 10：5 题还没达标（还差 5 题），10 题 2 倍', r4.g10_5.status === '还差 5 题' && !r4.g10_5.boostCls && /10 题/.test(r4.g10_10.status) && /2 倍/.test(r4.g10_10.status), r4.g10_5.status + ' / ' + r4.g10_10.status);
  check('④ 目标调到 3：完成 3 题达标且不显示小于 1 的倍数', /3 题/.test(r4.g3_3.status) && !/\d(\.\d)? 倍/.test(r4.g3_3.status) && r4.g3_3.boostCls, r4.g3_3.status);

  // ⑤ 真实点击 RESET：清零 → 还差 5 题，隐藏鼓励语
  await page.evaluate(() => { setDailyGoal(5); daily.count = 12; renderProgressPanel(); });
  const before = await page.locator('#dailyStatus').innerText();
  await page.locator('#progressPanel .pp-card .daily-reset-btn').click();
  await page.locator('#confirmYes').click();
  await new Promise(r => setTimeout(r, 200));
  const r5 = await page.evaluate(() => ({
    count: daily.count,
    countText: document.getElementById('dailyCount').textContent.trim(),
    status: document.getElementById('dailyStatus').textContent.trim(),
    boostCls: document.getElementById('dailyStatus').classList.contains('daily-boost'),
    cardCls: document.querySelector('#progressPanel .pp-card').className,
    saved: null,
  }));
  r5.saved = await page.evaluate(async () => (await idbGet('daily')).count);
  check('⑤ RESET 前为鼓励语（含 12 题、2.4 倍）', /12 题/.test(before) && /2\.4 倍/.test(before), before);
  check('⑤ RESET 后计数清零、恢复「还差 5 题」并隐藏鼓励语', r5.count === 0 && r5.countText === '0' && r5.status === '还差 5 题' && !r5.boostCls && !/daily-boosted/.test(r5.cardCls) && r5.saved === 0, JSON.stringify(r5));

  // ⑥ 实际累加（incDaily）到 5 题也会切换
  await page.evaluate(() => { for (let i = 0; i < 5; i++) incDaily(); });
  const r6 = await page.evaluate(() => ({ count: daily.count, status: document.getElementById('dailyStatus').textContent.trim().replace(/^(?:🎉|🔥|🚀)\s*/, ''), boostCls: document.getElementById('dailyStatus').classList.contains('daily-boost') }));
  check('⑥ incDaily 累计到 5 题显示达成鼓励', r6.count === 5 && /5 题/.test(r6.status) && /1 倍|目标达成|达标|完成目标|目标到手/.test(r6.status) && r6.boostCls, JSON.stringify(r6));

  // ⑦ 无 JS 报错
  check('⑦ 全程无 JS 运行时报错', errors.length === 0, errors.slice(0, 3).join(' ;; '));

  await browser.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
