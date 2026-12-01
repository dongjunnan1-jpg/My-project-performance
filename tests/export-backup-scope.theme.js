// [UI 2026-12-01] 导出备份范围弹窗 · 主题适配冒烟：切 4 种皮肤各截一张图
const pw = require('playwright-core');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 480, height: 760 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:18923/index.html', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => typeof exportBackup === 'function' && typeof applySkin === 'function', { timeout: 30000 });
  await sleep(1500);

  const skins = ['default', 'dark', 'eye', 'tiffany', 'chinaRed'];
  for (const s of skins) {
    await page.evaluate(sk => { applySkin(sk); exportBackup(); }, s);
    await sleep(350);
    const info = await page.evaluate(() => {
      const box = document.querySelector('.inline-confirm-box');
      const cs = getComputedStyle(box);
      const r = box.querySelector('input[name="bkScope"]');
      return {
        surface: cs.backgroundColor,
        text: cs.color,
        accent: getComputedStyle(r).accentColor,
        border: cs.borderRadius
      };
    });
    console.log(s, JSON.stringify(info));
    await page.screenshot({ path: '/tmp/bkscope_' + s + '.png' });
    await page.evaluate(() => {
      const ov = document.querySelector('div[style*="z-index:12000"]');
      if (ov) ov.remove();
    });
  }
  console.log('pageerrors:', errs.length ? errs : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
