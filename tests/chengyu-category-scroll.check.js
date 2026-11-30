// 验证：手机视口下点分类后，成语列表主体(.cy-main)应滚到视口顶部
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

(async () => {
  const htmlPath = path.resolve(__dirname, '..', 'index.html');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 497, height: 800 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto('file://' + htmlPath);
  await page.waitForTimeout(800);

  // 注入合成数据（走 IndexedDB qzdb / kv / chengyu_data）
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('qzdb', 2);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction('kv', 'readwrite');
        const store = tx.objectStore('kv');
        const data = [];
        const majors = ['超高频 50次以上', '高频 30-49次', '次高频 25-29次', '爱慕名利不务实', '办公管理相关', '比喻象征意象', '表明两者关系', '表示包容', '不重视', '成功与失败', '处境困难', '传递承担某物', '从细节看全貌', '促进成长或发展', '错误抉择和方向'];
        for (let i = 0; i < 991; i++) {
          const m = majors[i % majors.length];
          data.push({ '成语': '成语' + i, '释义': '释义' + i, '大类': m, '小类': '考' + (i % 40 + 1) + '次' });
        }
        const put = store.put(data, 'chengyu_data');
        put.onsuccess = () => resolve();
        put.onerror = () => reject(put.error);
      } catch (e) { reject(e); }
    };
    req.onerror = () => reject(req.error);
  }));

  // 打开成语小助手
  await page.evaluate(() => window.openToolFullscreen('chengyu'));
  await page.waitForTimeout(1200);
  const okApp = await page.evaluate(() => !!document.querySelector('#chengyuApp .cy-layout'));
  if (!okApp) throw new Error('chengyu layout not rendered');

  // 点击「办公管理相关」分类
  await page.evaluate(() => window.chengyuSetCategory('办公管理相关'));
  await page.waitForTimeout(1000); // 等 smooth scroll 完成

  const r = await page.evaluate(() => {
    const box = document.getElementById('toolFullscreen');
    const main = document.querySelector('#chengyuApp .cy-main');
    const mainTop = main.getBoundingClientRect().top - box.getBoundingClientRect().top;
    return { scrollTop: box.scrollTop, mainTop: Math.round(mainTop), scrollable: box.scrollHeight > box.clientHeight };
  });
  console.log('scrollTop=', r.scrollTop, 'mainTop=', r.mainTop, 'scrollable=', r.scrollable);
  if (!r.scrollable) throw new Error('页面不可滚动，测试无效');
  if (r.mainTop > 60) throw new Error('FAIL: 列表主体距视口顶 ' + r.mainTop + 'px，用户仍需下滑');
  console.log('✓ 点分类后列表主体已滚到视口顶部（mainTop=' + r.mainTop + 'px）');
  if (errors.length) throw new Error('JS errors: ' + errors.join('; '));
  console.log('✓ 无 JS 报错');
  await browser.close();
  console.log('PASS');
})().catch(e => { console.error(e.message); process.exit(1); });
