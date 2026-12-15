// 成语小助手「智能入口 + 分组视图默认」回归：
// 1) 默认/记忆为分组视图 2) 分类列表最前面有「🔥 开始背最高频」 3) 分组标题有「▶ 开始背」
// 4) 点击后进入背诵模式且分类正确 5) view 选择持久化
const { chromium } = require('playwright');
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + ' — ' + (d || '')); } };

const DATA = [
  { '成语': '频率甲', '释义': '甲', '大类': '超高频 50次以上', '小类': '考90次' },
  { '成语': '频率乙', '释义': '乙', '大类': '超高频 50次以上', '小类': '考74次' },
  { '成语': '普通丙', '释义': '丙', '大类': '其他普通组', '小类': '' },
  { '成语': '普通丁', '释义': '丁', '大类': '其他普通组', '小类': '' },
  { '成语': '普通戊', '释义': '戊', '大类': '其他普通组', '小类': '' },
  { '成语': '普通己', '释义': '己', '大类': '其他普通组', '小类': '' },
];

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.evaluate(() => openToolFullscreen('chengyu'));
  await sleep(800);
  await p.setInputFiles('#chengyuFile', [(() => { const f = path.join(os.tmpdir(), 'cy_smart.json'); fs.writeFileSync(f, JSON.stringify(DATA)); return f; })()]);
  await sleep(900);

  check('导入后默认分组视图', await p.evaluate(() => chengyuGetState().view === 'grouped'));
  const boxes = await p.evaluate(() => document.querySelectorAll('.cy-group-box').length);
  check('分组视图渲染了 2 个分组', boxes === 2, String(boxes));
  const order = await p.evaluate(() => Array.from(document.querySelectorAll('.cy-group-box-title')).map(e => e.textContent.trim().split(' ')[0]));
  check('超高频分组排在最前', order[0] && order[0].indexOf('超高频') === 0, JSON.stringify(order));
  const smartBtn = await p.evaluate(() => Array.from(document.querySelectorAll('.cy-category-list .btn')).some(b => b.textContent.trim().indexOf('开始背最高频') === 0 && !!b.querySelector('svg.ui-ico[data-ico="flame"]')));
  check('分类列表最前面有「开始背最高频」（含 SVG 火焰图标）', smartBtn);
  const groupStart = await p.evaluate(() => Array.from(document.querySelectorAll('.cy-group-box-title button')).filter(b => b.textContent.trim().indexOf('开始背') >= 0 && !!b.querySelector('svg.ui-ico[data-ico="play"]')).length);
  check('每个分组标题带「开始背」（含 SVG 播放图标）', groupStart === 2, String(groupStart));

  // 点智能入口 → 背诵模式 + 分类=超高频
  await p.evaluate(() => chengyuStartRecite(chengyuGetState().data.filter(x => x.major.indexOf('超高频') >= 0)[0].major));
  await sleep(400);
  const recite = await p.evaluate(() => ({ mode: chengyuGetState().mode, cat: chengyuGetState().category, word: (document.querySelector('.cy-recite-word') || { textContent: '' }).textContent }));
  check('智能入口进入背诵模式', recite.mode === 'recite' && recite.cat.indexOf('超高频') === 0, JSON.stringify(recite));
  check('背诵词属于超高频组', ['频率甲', '频率乙'].includes(recite.word), recite.word);

  // 分组标题的 ▶ 开始背：回浏览模式，点「其他普通组」的按钮
  await p.evaluate(() => { chengyuSetCategory('all'); chengyuSetMode('browse'); });
  await sleep(400);
  await p.evaluate(() => {
    const titles = Array.from(document.querySelectorAll('.cy-group-box-title'));
    const other = titles.find(t => t.textContent.indexOf('其他普通组') >= 0);
    other.querySelector('button').click();
  });
  await sleep(400);
  const recite2 = await p.evaluate(() => ({ mode: chengyuGetState().mode, cat: chengyuGetState().category }));
  check('分组「▶ 开始背」直达该组背诵', recite2.mode === 'recite' && recite2.cat === '其他普通组', JSON.stringify(recite2));

  // 视图选择持久化：切平铺 → 刷新页面 → 仍是平铺；再切回分组
  await p.evaluate(() => chengyuSetMode('browse'));
  await sleep(300);
  await p.evaluate(() => chengyuSetView('flat'));
  await sleep(400);
  await p.reload({ waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.evaluate(() => openToolFullscreen('chengyu'));
  await sleep(600);
  check('平铺选择已持久化', await p.evaluate(() => chengyuGetState().view === 'flat'));
  await p.evaluate(() => chengyuSetView('grouped'));
  await sleep(300);
  check('无 JS 报错', errs.length === 0, errs.join('|'));

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
