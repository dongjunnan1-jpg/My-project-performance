/**
 * 回归：暗夜/护眼皮肤下 筛选栏 select、正确率输入、控制栏搜索框与按钮、
 * 清除筛选/上传按钮、上传区 select、筛选图标颜色 全部适配
 */
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForFunction(() => typeof applySkin === 'function' && typeof refreshFilterIcons === 'function', { timeout: 30_000 });
  // 让 controls/filter-bar 显示出来
  await page.evaluate(() => {
    document.getElementById('controls').style.display = 'flex';
    document.getElementById('filterBar').style.display = 'flex';
    document.getElementById('uploadZone').style.display = 'flex';
  });
  const probe = () => page.evaluate(() => {
    const bg = el => getComputedStyle(el).backgroundColor;
    const col = el => getComputedStyle(el).color;
    const out = {};
    out.controlsBg = bg(document.getElementById('controls'));
    out.searchBg = bg(document.getElementById('searchBox'));
    out.searchColor = col(document.getElementById('searchBox'));
    const btn = document.querySelector('#controls .controls-grid .btn');
    out.ctrlBtnBg = bg(btn); out.ctrlBtnColor = col(btn);
    const sel = document.getElementById('yearFilter');
    out.selBg = bg(sel); out.selColor = col(sel);
    out.ratioBg = bg(document.getElementById('minRatioInput'));
    const clr = document.querySelector('.filter-bar button[onclick*="clearFilters"]');
    out.clearBg = bg(clr); out.clearColor = col(clr);
    out.uploadSelBg = bg(document.getElementById('zoneSelect'));
    out.uploadBtnBg = bg(document.getElementById('uploadButton'));
    const icon = document.getElementById('sfIconDyn').textContent;
    out.iconHasLightStroke = icon.includes("%238fc1ed");
    out.iconHasDarkStroke = icon.includes("%231f2937");
    return out;
  });
  // 暗夜
  await page.evaluate(() => applySkin('dark'));
  await page.waitForTimeout(300);
  const dark = await probe();
  // 护眼
  await page.evaluate(() => applySkin('eye'));
  await page.waitForTimeout(300);
  const eye = await probe();
  // 默认
  await page.evaluate(() => applySkin('default'));
  await page.waitForTimeout(300);
  const dflt = await probe();

  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) process.exitCode = 1; };
  console.log('dark :', JSON.stringify(dark));
  console.log('eye  :', JSON.stringify(eye));
  console.log('dflt :', JSON.stringify(dflt));
  const DARK_CARD = 'rgb(45, 55, 72)', DARK_TX = 'rgb(226, 232, 240)', DARK_BR = 'rgb(74, 85, 104)';
  check('暗夜:控制栏卡深色', dark.controlsBg === 'rgb(28, 35, 51)', dark.controlsBg);
  check('暗夜:搜索框深底浅字', dark.searchBg === DARK_CARD && dark.searchColor === DARK_TX, dark.searchBg + '/' + dark.searchColor);
  check('暗夜:控制栏按钮深底', dark.ctrlBtnBg === DARK_CARD && dark.ctrlBtnColor === DARK_TX, dark.ctrlBtnBg);
  check('暗夜:筛选select深底浅字', dark.selBg === DARK_CARD && dark.selColor === DARK_TX, dark.selBg + '/' + dark.selColor);
  check('暗夜:正确率输入深底', dark.ratioBg === DARK_CARD, dark.ratioBg);
  check('暗夜:清除筛选深底', dark.clearBg === DARK_CARD && dark.clearColor === DARK_TX, dark.clearBg + '/' + dark.clearColor);
  check('暗夜:上传区select深底', dark.uploadSelBg === DARK_CARD, dark.uploadSelBg);
  check('暗夜:上传按钮深底', dark.uploadBtnBg === DARK_CARD, dark.uploadBtnBg);
  check('暗夜:筛选图标浅色线稿', dark.iconHasLightStroke && !dark.iconHasDarkStroke, '');
  check('护眼:筛选select淡绿底', eye.selBg === 'rgb(232, 245, 233)', eye.selBg);
  check('护眼:控制栏淡绿卡', eye.controlsBg === 'rgb(232, 245, 233)', eye.controlsBg);
  check('默认:筛选select仍白底', dflt.selBg === 'rgb(255, 255, 255)', dflt.selBg);
  check('默认:图标恢复主题深色线稿', !dflt.iconHasLightStroke, '');
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
