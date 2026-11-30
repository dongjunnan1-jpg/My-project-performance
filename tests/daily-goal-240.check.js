const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 900, height: 800 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForFunction(() => typeof loadDaily === 'function', { timeout: 30_000 });
  const r = await page.evaluate(async () => {
    const out = {};
    // ① 空库：默认 240
    await loadDaily();
    out.defaultGoal = daily.goal;
    // ② 旧库存了 50：应一次性迁移为 240
    daily.goal = 50; delete daily._g240;
    await idbSet('daily', JSON.parse(JSON.stringify(daily)));
    daily = { date:'', count:0, goal:50 };
    await loadDaily();
    out.migrated = daily.goal;
    out.flagSet = daily._g240 === 1;
    out.persisted = (await idbGet("daily")).goal;
    // ③ 迁移后用户手动改回 50：不再二次迁移
    setDailyGoal(50);
    await loadDaily();
    out.respectManual50 = daily.goal === 50;
    // ④ 非法输入回退 240
    setDailyGoal('abc');
    out.invalidFallback = daily.goal;
    // ⑤ 界面显示
    renderProgressPanel();
    out.span = document.getElementById('dailyGoal').textContent;
    out.input = document.getElementById('dailyGoalInput').value;
    return out;
  });
  console.log(JSON.stringify(r));
  const check = (n, ok) => { console.log((ok ? '✓' : '✗') + ' ' + n); if (!ok) process.exitCode = 1; };
  check('① 空库默认 240', r.defaultGoal === 240);
  check('② 旧库 50 自动迁到 240', r.migrated === 240 && r.flagSet && r.persisted === 240);
  check('③ 手动改回 50 不再被迁移', r.respectManual50);
  check('④ 非法输入回退 240', r.invalidFallback === 240);
  check('⑤ 界面显示 240', r.span === '240' && r.input === '240');
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
