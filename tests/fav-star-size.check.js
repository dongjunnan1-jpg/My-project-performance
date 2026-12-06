/**
 * 回归：收藏星按钮与 🔊 语音讲解按钮同规格（尺寸、字号、圆形边框一致）
 *
 * [TITLE 2026-12-07] 手机窄屏（≤430px）为让「正确率 + 难度 + 评论数」留在题号那一行，
 * 两个图标同步缩到 28px；桌面仍是 32px。核心不变量是「两者永远同规格」，尺寸档位随断点。
 */
const { chromium } = require('playwright');
const path = require('path');

const CASES = [
  { label: '手机 390px', width: 390, size: '28px' },
  { label: '桌面 1024px', width: 1024, size: '32px' }
];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let bad = 0;
  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) bad++; };

  for (const c of CASES) {
    const page = await (await browser.newContext({ viewport: { width: c.width, height: 844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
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

    if (r.miss) { check(c.label + '：两元素均渲染', false, r.miss); }
    else {
      check(c.label + '：宽度一致且为 ' + c.size, r.fav.w === r.spk.w && r.fav.w === c.size, r.fav.w + ' vs ' + r.spk.w);
      check(c.label + '：高度一致且为 ' + c.size, r.fav.h === r.spk.h && r.fav.h === c.size, r.fav.h + ' vs ' + r.spk.h);
      check(c.label + '：字号一致', r.fav.fs === r.spk.fs, r.fav.fs + ' vs ' + r.spk.fs);
      check(c.label + '：圆形边框一致', r.fav.br === r.spk.br && r.fav.border === r.spk.border, r.fav.br + ' vs ' + r.spk.br);
    }
    const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
    check(c.label + '：无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
    await page.close();
  }

  await browser.close();
  console.log(bad === 0 ? '\n全部通过' : '\n失败 ' + bad + ' 项');
  process.exit(bad === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
