/** 回归：暗夜皮肤成语小助手 计数/标签/主题按钮/最高频按钮/背诵答案区 全部可读 */
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('qzdb', 2);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('kv', 'readwrite');
      const data = Array.from({ length: 40 }, (_, i) => ({
        成语: '成语' + i, 释义: '释义' + i,
        大类: i < 8 ? '超高频 51次以上' : '高频 31-50次',
        小类: '考' + (i + 1) + '次', 主题: i % 2 ? '看法一致' : ''
      }));
      const put = tx.objectStore('kv').put(data, 'chengyu_data');
      put.onsuccess = () => resolve(); put.onerror = () => reject(put.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.evaluate(() => { applySkin('dark'); window.openToolFullscreen('chengyu'); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { if (typeof chengyuSetView === 'function') chengyuSetView('flat'); chengyuSetCategory('all'); });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const cs = el => getComputedStyle(el);
    const out = {};
    const hotBtn = document.querySelector('#chengyuApp .cy-category-list .btn:not(.btn-primary):not(.cy-hot) .cy-n');
    out.cyN = hotBtn ? { color: cs(hotBtn).color, opacity: cs(hotBtn).opacity } : null;
    const hot = document.querySelector('#chengyuApp .cy-hot');
    out.hot = hot ? { color: cs(hot).color, bg: cs(hot).backgroundColor } : null;
    out.hotN = hot ? cs(hot.querySelector('.cy-n')).color : null;
    const tag = document.querySelector('#chengyuApp .cy-tag');
    out.tag = tag ? { color: cs(tag).color, bg: cs(tag).backgroundColor } : null;
    const ttag = document.querySelector('#chengyuApp .cy-theme-tag');
    out.themeTag = ttag ? { color: cs(ttag).color, bg: cs(ttag).backgroundColor } : null;
    const tbtn = document.querySelector('#chengyuApp .cy-theme-btn');
    out.themeBtn = tbtn ? { color: cs(tbtn).color, bg: cs(tbtn).backgroundColor } : null;
    return out;
  });
  const recite = await page.evaluate(() => new Promise(res => {
    chengyuStartRecite('超高频 51次以上');
    setTimeout(() => {
      if (typeof chengyuShowAnswer === 'function') chengyuShowAnswer();
      setTimeout(() => {
        const a = document.querySelector('#chengyuApp .cy-recite-answer');
        res(a ? { bg: getComputedStyle(a).backgroundColor, color: getComputedStyle(a).color } : null);
      }, 250);
    }, 250);
  }));
  const dflt = await page.evaluate(() => new Promise(res => {
    applySkin('default');
    setTimeout(() => {
      const cs = el => getComputedStyle(el);
      res({
        n: cs(document.querySelector('#chengyuApp .cy-n')).opacity,
        tagBg: cs(document.querySelector('#chengyuApp .cy-tag')).backgroundColor,
        tagColor: cs(document.querySelector('#chengyuApp .cy-tag')).color,
        btnBg: cs(document.querySelector('#chengyuApp .cy-theme-btn')).backgroundColor
      });
    }, 300);
  }));
  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + JSON.stringify(d))); if (!ok) process.exitCode = 1; };
  console.log('dark :', JSON.stringify(r));
  console.log('rec  :', JSON.stringify(recite));
  console.log('dflt :', JSON.stringify(dflt));
  check('暗夜:计数徽章不透明且浅色', r.cyN && r.cyN.opacity === '1' && r.cyN.color === 'rgb(201, 214, 230)', r.cyN); // 非选中分类行
  check('暗夜:最高频按钮亮琥珀字', r.hot && r.hot.color === 'rgb(253, 186, 116)', r.hot);
  check('暗夜:最高频计数金黄', r.hotN === 'rgb(252, 211, 77)', r.hotN);
  check('暗夜:成语标签深底浅蓝字', r.tag && r.tag.color === 'rgb(169, 204, 239)' && r.tag.bg !== 'rgb(219, 234, 254)', r.tag);
  check('暗夜:主题标签淡紫亮字', r.themeTag && r.themeTag.color === 'rgb(196, 181, 253)', r.themeTag);
  check('暗夜:主题按钮深底浅蓝字', r.themeBtn && r.themeBtn.bg === 'rgb(28, 35, 51)' && r.themeBtn.color === 'rgb(143, 193, 237)', r.themeBtn);
  check('暗夜:背诵答案区深底浅字', recite && recite.bg === 'rgb(36, 48, 68)' && recite.color === 'rgb(230, 237, 245)', recite);
  check('默认:计数徽章保持 0.75', dflt.n === '0.75', dflt.n);
  check('默认:标签恢复浅底深字', dflt.tagBg === 'rgb(238, 244, 252)' && dflt.tagColor === 'rgb(45, 55, 72)', dflt);
  check('默认:主题按钮恢复白底', dflt.btnBg === 'rgb(255, 255, 255)', dflt.btnBg);
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
