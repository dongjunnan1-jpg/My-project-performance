/**
 * 冒烟：导出备份范围选择（B1 2026-12-01）— 真浏览器跑通 UI 与核心链路
 * 用本机缓存 playwright-core + 系统 Chrome，不走项目依赖。
 * 场景（空题库）：
 *   A. 点「导出备份」→ 弹出范围选择框（3 个单选 + 7 个分区复选框）
 *   B. 自选分区 0 勾选 → 提示「请至少勾选一个分区」
 *   C. 全库导出 → 进入核心流程 → 空库提示「无需备份」（证明 exportBackupCore(list) 已接通）
 *   D. 仅当前分区 → 同样进入核心流程（zones=[activeZone]）
 */
const path = require('node:path');
const pw = require('playwright-core');
const URL_ = 'http://127.0.0.1:18923/index.html';
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + ' — ' + (d || '')); } };

(async () => {
  const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });

  await page.goto(URL_, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // A. 打开范围选择框（空库下侧栏按钮不可见，直接调入口函数——与按钮 onclick 同一入口）
  await page.evaluate(() => exportBackup());
  await page.waitForTimeout(400);
  const box = page.locator('#bkScopeGo');
  check('范围选择框出现（含开始导出按钮）', await box.count() === 1);
  check('三种模式单选齐全', await page.locator('input[name="bkScope"]').count() === 3);
  check('7 个分区复选框', await page.locator('.bk-zone-pick').count() === 7);
  const pickDisabledDefault = await page.locator('.bk-zone-pick').first().isDisabled();
  check('非自选模式下复选框禁用', pickDisabledDefault === true);

  // B. 自选 0 勾选 → 阻止
  await page.locator('input[name="bkScope"][value="pick"]').check();
  await page.waitForTimeout(150);
  const enabledNow = await page.locator('.bk-zone-pick').first().isDisabled();
  check('切到自选后复选框启用', enabledNow === false);
  const cb = page.locator('.bk-zone-pick').first();
  if (await cb.isChecked()) await cb.uncheck();
  await page.locator('.bk-zone-pick').nth(1).uncheck().catch(() => {});
  await page.locator('.bk-zone-pick').nth(2).uncheck().catch(() => {});
  await page.locator('.bk-zone-pick').nth(3).uncheck().catch(() => {});
  await page.locator('.bk-zone-pick').nth(4).uncheck().catch(() => {});
  await page.locator('.bk-zone-pick').nth(5).uncheck().catch(() => {});
  await page.locator('.bk-zone-pick').nth(6).uncheck().catch(() => {});
  dialogs.length = 0;
  await page.locator('#bkScopeGo').click();
  await page.waitForTimeout(500);
  check('0 勾选被阻止并提示', dialogs.some(m => m.includes('请至少勾选一个分区')), dialogs.join(' | '));
  const stillOpen = await page.locator('#bkScopeGo').count();
  check('阻止后选择框未关闭', stillOpen === 1);

  // C. 全库导出 → 核心流程 → 空库提示
  await page.locator('input[name="bkScope"][value="all"]').check();
  dialogs.length = 0;
  await page.locator('#bkScopeGo').click();
  await page.waitForTimeout(3000);
  check('全库导出进入核心流程（空库提示「无需备份」）',
    dialogs.some(m => m.includes('无需备份')), dialogs.join(' | '));
  check('选择框已关闭', await page.locator('#bkScopeGo').count() === 0);

  // D. 仅当前分区
  await page.evaluate(() => exportBackup());
  await page.waitForTimeout(300);
  await page.locator('input[name="bkScope"][value="cur"]').check();
  dialogs.length = 0;
  await page.locator('#bkScopeGo').click();
  await page.waitForTimeout(3000);
  check('仅当前分区同样进入核心流程',
    dialogs.some(m => m.includes('无需备份')), dialogs.join(' | '));

  check('全程无页面 JS 错误', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
