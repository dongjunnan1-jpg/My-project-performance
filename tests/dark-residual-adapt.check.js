const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', String(e).slice(0,120)));
  await page.goto('file://' + path.resolve('index.html'), { timeout: 60_000 });
  await page.waitForFunction(() => typeof applySkin === 'function', { timeout: 30_000 });
  await page.evaluate(() => {
    applySkin('dark');
    document.getElementById('controls').style.display = 'flex';
    document.getElementById('filterBar').style.display = 'flex';
    document.getElementById('uploadZone').style.display = 'flex';
    document.getElementById('fileListContainer').style.display = 'block';
  });
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const dump = (sel, label) => {
      const el = document.querySelector(sel);
      if (!el) return label + ': NOT FOUND';
      const cs = getComputedStyle(el);
      return label + ': bg=' + cs.backgroundColor + ' color=' + cs.color + ' border=' + cs.borderTopColor;
    };
    const out = [];
    out.push(dump('#fileToggleBtn', '文件按钮'));
    out.push(dump('#uploadButton', '上传按钮'));
    out.push(dump('.wrong-only-btn', '错题集按钮'));
    out.push(dump('.auto-solution-btn', '解析按钮'));
    out.push(dump('#sourceFilter', '全部来源input'));
    const ps = getComputedStyle(document.getElementById('sourceFilter'), '::placeholder');
    out.push('全部来源placeholder: color=' + ps.color + ' opacity=' + ps.opacity);
    out.push(dump('#searchBox', '搜索框'));
    out.push(dump('#zoneSelect', '分区select'));
    out.push(dump('#yearFilter', '年份select'));
    out.push(dump('#statusFilter', '状态select'));
    out.push(dump('.sf-multi-btn', '排序按钮'));
    // 上传区整块
    out.push(dump('#uploadZone', '上传区'));
    out.push(dump('#fileListContainer', '文件列表容器'));
    out.push(dump('.file-info', 'fileInfo'));
    out.push(dump('#zoneNameLabel', 'zoneNameLabel'));
    out.push(dump('.file-tabs', 'fileTabs'));
    // 控制栏其他
    out.push(dump('.search-clear', '搜索清除按钮'));
    // 策略选择等多选按钮
    const msBtn = document.querySelector('.filter-bar button');
    return out.join('\n');
  });
  console.log(r);
  await browser.close();
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
