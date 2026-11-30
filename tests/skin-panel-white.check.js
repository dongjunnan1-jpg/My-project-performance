const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForFunction(() => typeof toggleSkinPanel === 'function', { timeout: 30_000 });
  const r = await page.evaluate(async () => {
    const out = {};
    localStorage.setItem('qz_skin', 'titian');
    if (typeof applySkin === 'function') applySkin('titian');
    toggleSkinPanel();
    await new Promise(r2 => setTimeout(r2, 100));
    const p = document.getElementById('skinPanel');
    const cs = getComputedStyle(p);
    out.panelBg = cs.backgroundColor;
    out.panelWhite = cs.backgroundColor === 'rgb(255, 255, 255)';
    const title = p.querySelector('span');
    out.titleColor = getComputedStyle(title).color;
    const opts = [...p.querySelectorAll('.skin-opt')];
    out.optCount = opts.length;
    const inactive = opts.find(o => o.dataset.skin !== 'titian');
    const active = opts.find(o => o.dataset.skin === 'titian');
    out.inactiveLight = getComputedStyle(inactive).backgroundColor === 'rgb(248, 250, 252)';
    out.inactiveTextDark = getComputedStyle(inactive).color === 'rgb(31, 41, 55)';
    out.activeBg = getComputedStyle(active).backgroundColor;      // 期望 #eef4fc
    out.activeBorder = getComputedStyle(active).borderTopColor;   // 期望 #60a5fa
    out.allOptSwatchesKept = opts.every(o => { const s=o.querySelector('div'); return s && getComputedStyle(s).backgroundImage !== 'none' || getComputedStyle(s).backgroundColor !== 'rgba(0, 0, 0, 0)'; });
    const hint = [...p.querySelectorAll('div')].find(d => d.textContent.includes('点击主题切换'));
    out.hintLight = getComputedStyle(hint).backgroundColor === 'rgb(241, 245, 249)';
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) process.exitCode = 1; };
  check('面板白底', r.panelWhite, r.panelBg);
  check('标题深色', r.titleColor === 'rgb(31, 41, 55)', r.titleColor);
  check('13个选项齐全', r.optCount === 13, r.optCount);
  check('未选中=浅灰卡片+深字', r.inactiveLight && r.inactiveTextDark);
  check('选中=淡蓝底+蓝边', r.activeBg === 'rgb(238, 244, 252)' && r.activeBorder === 'rgb(96, 165, 250)', r.activeBg + ' / ' + r.activeBorder);
  check('色块渐变保留', r.allOptSwatchesKept);
  check('底部提示浅色', r.hintLight);
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
