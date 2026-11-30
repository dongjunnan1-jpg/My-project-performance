const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForFunction(() => typeof applySkin === 'function', { timeout: 30_000 });
  const r = await page.evaluate(() => {
    applySkin('dark');
    const cs = el => getComputedStyle(el);
    const m = document.getElementById('qzBootMask');
    const out = {};
    out.maskBg = cs(m).backgroundColor;
    out.logo = cs(m.querySelector('.qz-boot-logo')).color;
    out.tip = cs(m.querySelector('.qz-boot-tip')).color;
    out.spin = cs(m.querySelector('.qz-boot-spin')).borderTopColor;
    return out;
  });
  const dflt = await page.evaluate(() => new Promise(res => {
    applySkin('default');
    setTimeout(() => { const cs = el => getComputedStyle(el); const m = document.getElementById('qzBootMask'); res({ logo: cs(m.querySelector('.qz-boot-logo')).color }); }, 250);
  }));
  console.log('dark:', JSON.stringify(r));
  console.log('dflt:', JSON.stringify(dflt));
  const ok = r.maskBg === 'rgb(11, 18, 32)' && r.logo === 'rgb(226, 232, 240)' && r.tip === 'rgb(168, 182, 200)' && r.spin === 'rgb(143, 193, 237)' && dflt.logo !== 'rgb(226, 232, 240)';
  console.log(ok ? 'ALL_PASS' : 'FAIL');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
