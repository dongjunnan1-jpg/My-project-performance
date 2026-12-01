/** 回归：收藏星按钮与 🔊 语音讲解按钮同规格 32×32 圆形 15px */
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    // 注入一道题
    window.db = window.db || { gk: {}, mk: {}, sy: {}, zy: {}, ms: {} };
    const fid = 'favtest';
    db.gk[fid] = { name: '收藏尺寸测试', fileName: 'favtest.json', questions: [{ type: 'single', content: '测试题干', options: ['A', 'B', 'C', 'D'], answer: 'A', _qid: 'favq1' }] };
    renderQuestions && renderQuestions();
    return new Promise(res => setTimeout(() => {
      const fav = document.querySelector('.q-fav');
      const spk = document.querySelector('.q-title .q-speak-btn');
      if (!fav || !spk) return res({ miss: !fav ? 'q-fav' : 'q-speak-btn' });
      const cs = el => getComputedStyle(el);
      const a = cs(fav), b = cs(spk);
      res({
        fav: { w: a.width, h: a.height, fs: a.fontSize, br: a.borderRadius, border: a.borderTopWidth, display: a.display },
        spk: { w: b.width, h: b.height, fs: b.fontSize, br: b.borderRadius, border: b.borderTopWidth, display: b.display }
      });
    }, 400));
  });
  console.log(JSON.stringify(r, null, 1));
  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) process.exitCode = 1; };
  if (r.miss) { check('两元素均渲染', false, r.miss); }
  else {
    check('宽度一致 32px', r.fav.w === r.spk.w && r.fav.w === '32px', r.fav.w + ' vs ' + r.spk.w);
    check('高度一致 32px', r.fav.h === r.spk.h && r.fav.h === '32px', r.fav.h + ' vs ' + r.spk.h);
    check('字号一致 15px', r.fav.fs === r.spk.fs, r.fav.fs + ' vs ' + r.spk.fs);
    check('圆形边框一致', r.fav.br === r.spk.br && r.fav.border === r.spk.border, r.fav.br + ' vs ' + r.spk.br);
  }
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
