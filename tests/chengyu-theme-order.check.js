// 验证：① 频次档按最多次数降序排列 ② 主题下拉筛选与频次叠加 ③ 背诵/测试受主题筛选影响
const { chromium } = require('playwright');
const path = require('path');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('✓', name);
  else { failed++; console.error('✗', name, extra || ''); }
}
(async () => {
  const htmlPath = path.resolve(__dirname, '..', 'index.html');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + htmlPath);
  await page.waitForTimeout(800);

  // 注入混合数据：3 个频次档 + 2 个主题 + 无主题词
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('qzdb', 2);
    req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('kv', 'readwrite');
      const data = [
        { 成语: '高词一', 释义: '释义一', 大类: '超高频 51次以上', 小类: '考90次', 主题: '心态相关' },
        { 成语: '高词二', 释义: '释义二', 大类: '超高频 51次以上', 小类: '考80次', 主题: '心态相关' },
        { 成语: '中词一', 释义: '释义三', 大类: '常考 11-20次', 小类: '考15次', 主题: '改革创新' },
        { 成语: '中词二', 释义: '释义四', 大类: '常考 11-20次', 小类: '考12次', 主题: '' },
        { 成语: '低词一', 释义: '释义五', 大类: '长尾 仅考1次', 小类: '考1次', 主题: '改革创新' },
        { 成语: '中词三', 释义: '释义七', 大类: '中频 6-10次', 小类: '考8次', 主题: '改革创新' },
        { 成语: '低词二', 释义: '释义八', 大类: '长尾 仅考2次', 小类: '考2次', 主题: '改革创新' },
        { 成语: '高词三', 释义: '释义六', 大类: '高频 31-50次', 小类: '考40次', 主题: '' },
      ];
      const put = tx.objectStore('kv').put(data, 'chengyu_data');
      put.onsuccess = () => resolve(); put.onerror = () => reject(put.error);
    };
    req.onerror = () => reject(req.error);
  }));

  await page.evaluate(() => window.openToolFullscreen('chengyu'));
  await page.waitForTimeout(1200);

  // ① 频次档降序：超高频(51) → 高频(31) → 常考(11) → 长尾(1)
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#chengyuApp .cy-category-list .btn span:first-child')).map(s => s.textContent)
      .filter(t => t && t !== '全部' && t.indexOf('开始背') < 0));
  console.log('侧栏顺序:', JSON.stringify(order));
  check('频次档降序', JSON.stringify(order) === JSON.stringify(['超高频 51次以上', '高频 31-50次', '常考 11-20次', '中频 6-10次', '长尾 仅考2次', '长尾 仅考1次']), order.join('|'));

  // ② 主题面板（主应用 qf-panel 同款）：触发按钮 + 弹层选项
  const btnTxt = await page.evaluate(() => {
    const b = document.querySelector('#chengyuApp .cy-theme-btn');
    return b ? b.textContent : '';
  });
  check('主题触发按钮存在', btnTxt.indexOf('主题') >= 0 && btnTxt.indexOf('全部') >= 0, btnTxt);
  await page.evaluate(() => chengyuToggleThemePanel());
  await page.waitForTimeout(300);
  const panel = await page.evaluate(() => {
    const p = document.querySelector('#chengyuApp .cy-theme-panel');
    if (!p) return null;
    const opts = Array.from(p.querySelectorAll('.qf-opt')).map(o => o.dataset.theme);
    return { isQf: p.classList.contains('qf-panel'), opts, hasSearch: !!p.querySelector('.qf-shead input') };
  });
  check('弹层用 qf-panel 风格', !!panel && panel.isQf, String(!!panel));
  check('面板含搜索头', !!panel && panel.hasSearch, '');
  check('面板含 2 个主题+全部主题', !!panel && panel.opts.length === 3 && panel.opts.includes('all') && panel.opts.includes('心态相关') && panel.opts.includes('改革创新'), JSON.stringify(panel && panel.opts));
  // 搜索过滤
  await page.evaluate(() => { const i = document.querySelector('#chengyuApp .cy-theme-panel .qf-shead input'); i.value = '改革'; chengyuFilterThemeOpts('改革'); });
  const visible = await page.evaluate(() => Array.from(document.querySelectorAll('#chengyuApp .cy-theme-panel .qf-opt')).filter(o => o.style.display !== 'none').map(o => o.dataset.theme));
  check('搜索过滤主题', visible.length === 1 && visible[0] === '改革创新', JSON.stringify(visible));
  // 点选主题
  await page.evaluate(() => document.querySelector('#chengyuApp .cy-theme-panel .qf-opt[data-theme=\'改革创新\']').click());
  await page.waitForTimeout(600);
  const panelGone = await page.evaluate(() => !document.querySelector('#chengyuApp .cy-theme-panel'));
  check('选后面板收起', panelGone, '');

  // 选主题=改革创新 → 命中 4 条
  await page.evaluate(() => chengyuSetTheme('改革创新'));
  await page.waitForTimeout(600);
  let words = await page.evaluate(() => chengyuGetState().data.filter(x =>
    (x.theme === '改革创新')).map(x => x.word));
  check('主题筛选命中 4 条', words.length === 4, JSON.stringify(words));
  const selPersist = await page.evaluate(() => JSON.parse(localStorage.getItem('chengyu_state')).theme);
  check('主题选择持久化', selPersist === '改革创新', selPersist);
  const btnTxt2 = await page.evaluate(() => (document.querySelector('#chengyuApp .cy-theme-btn') || { textContent: '' }).textContent);
  check('按钮标签同步当前主题', btnTxt2.indexOf('改革创新') >= 0, btnTxt2);

  // 主题 + 频次叠加：常考 11-20次 × 改革创新 = 中词一
  await page.evaluate(() => chengyuSetCategory('常考 11-20次'));
  await page.waitForTimeout(600);
  words = await page.evaluate(() => {
    // 分组视图词条用 .cy-gw
    return Array.from(document.querySelectorAll('#chengyuApp .cy-gw')).map(x => x.textContent);
  });
  check('主题×频次叠加只剩中词一', words.includes('中词一') && words.length === 1, JSON.stringify(words));

  // ③ 背诵模式受主题筛选影响（category=all + theme=改革创新 → 不可能出现高词一）
  await page.evaluate(() => { chengyuSetCategory('all'); chengyuSetTheme('改革创新'); chengyuStartRecite('all'); });
  await page.waitForTimeout(600);
  let bad = false;
  for (let i = 0; i < 10; i++) {
    const w = await page.evaluate(() => { const el = document.querySelector('#chengyuApp .cy-recite-word'); return el ? el.textContent : ''; });
    if (w === '高词一' || w === '高词二' || w === '中词二' || w === '高词三') bad = true;
    await page.evaluate(() => chengyuMark(true));
  }
  check('背诵只出主题内成语', !bad, '出现了主题外成语');

  // 测试模式同样生效
  await page.evaluate(() => chengyuSetMode('test'));
  await page.waitForTimeout(800);
  const testWords = await page.evaluate(() => {
    const s = chengyuGetState();
    return s.test.questions.map(q => q.item.word);
  });
  check('测试只出主题内成语', testWords.every(w => ['中词一', '低词一', '中词三', '低词二'].includes(w)), JSON.stringify(testWords));

  // 主题标签展示（分组视图 + 平铺视图）
  const gtag = await page.evaluate(() => document.querySelectorAll('#chengyuApp .cy-theme-tag').length);
  await page.evaluate(() => { chengyuSetTheme('all'); chengyuSetMode('browse'); chengyuSetView('flat'); });
  await page.waitForTimeout(600);
  const tagCnt = await page.evaluate(() => document.querySelectorAll('#chengyuApp .cy-theme-tag').length);
  check('卡片显示主题标签', tagCnt > 0, 'tagCnt=' + tagCnt);

  if (errors.length) { failed++; console.error('JS errors:', errors.join('; ')); }
  await browser.close();
  if (failed) { console.error(failed + ' failed'); process.exit(1); }
  console.log('PASS');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
