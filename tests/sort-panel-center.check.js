/**
 * 回归：排序面板（排序方式 + 正确率区间）位置与其它筛选面板一致 —— 2026-11-26
 *
 * 现象（用户截图）：点「默认顺序」弹出排序面板，面板贴着该格左边缘展开，
 *   手机上偏到右侧、右沿还溢出屏幕。
 * 根因：`.sf-multi-panel` 是 position:absolute; left:0，锚在 .sf-multi 上，
 *   而年份 / 地区 / 题型面板早已改成 fixed + qfPlacePanel()（手机居中 340）。
 *
 * 断言：
 *   ① 手机 390：排序面板与年份面板 left / width / 圆角样式一致（水平居中）；
 *   ② 手机 390：面板右沿不超出视口；
 *   ③ 桌面 1280：left 贴住按钮左边缘、宽 300（与年份面板同规则）；
 *   ④ 选一项后 filterState.sortBy 生效、面板收起；
 *   ⑤ 面板打开时滚动页面 → 面板收起；
 *   ⑥ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/sort-panel-center.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'sort-panel-center-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const out = [];
  ['判断推理', '常识判断', '言语理解与表达'].forEach(mod => {
    (by[mod] || []).forEach(q => {
      if (out.length >= 30) return;
      const c = JSON.parse(JSON.stringify(q));
      c.source = '2024年国家公务员录用考试《行测》第' + (out.length + 1) + '题';
      c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
      out.push(c);
    });
  });
  if (out.length < 30) return null;
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_排序面板测试30题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_排序面板测试30题', questionCount: out.length, questions: out }));
  return file;
}

const rectOf = (p, sel) => p.evaluate(s => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), w: Math.round(r.width) };
}, sel);

async function boot(b, vw, vh, fixture) {
  const p = await b.newPage({ viewport: { width: vw, height: vh } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 30) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(900);
  return { p, errs };
}

const clickByBox = async (p, sel) => {
  await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), sel);
  await sleep(250);
  const c = await p.evaluate(s => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, sel);
  await p.mouse.click(c.x, c.y);
  await sleep(450);
};

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });

  // ① ② 手机
  {
    const { p, errs } = await boot(b, 390, 844, fixture);
    await clickByBox(p, '#yearFilter');
    const yearR = await rectOf(p, '.qf-panel.open');
    await p.keyboard.press('Escape');
    await sleep(300);
    await clickByBox(p, '#sfMultiBtn');
    const sortR = await rectOf(p, '#sfMultiPanel.open');
    const vw = await p.evaluate(() => window.innerWidth);
    console.log('  手机 year:', JSON.stringify(yearR), ' sort:', JSON.stringify(sortR));
    check('① 手机：排序面板与年份面板同宽', !!sortR && sortR.w === yearR.w, (sortR && sortR.w) + ' vs ' + yearR.w);
    check('① 手机：排序面板与年份面板左边缘一致（都居中）',
      !!sortR && Math.abs(sortR.left - yearR.left) <= 1, (sortR && sortR.left) + ' vs ' + yearR.left);
    check('① 手机：居中 = (视口 − 宽)/2',
      !!sortR && Math.abs(sortR.left - Math.round((vw - sortR.w) / 2)) <= 1, (sortR && sortR.left) + ' / vw=' + vw);
    check('② 手机：右沿不超出视口', !!sortR && sortR.right <= vw - 4, (sortR && sortR.right) + ' <= ' + (vw - 4));

    // ④ 选一项
    await p.evaluate(() => {
      const o = [...document.querySelectorAll('#sfMultiPanel .sf-opt')]
        .find(x => x.getAttribute('data-group') === 'sort' && x.getAttribute('data-value') === 'ratioDesc');
      if (o) o.click();
    });
    await sleep(600);
    const st = await p.evaluate(() => ({ sortBy: filterState.sortBy, open: !!document.querySelector('#sfMultiPanel.open') }));
    check('④ 选「正确率高到低」写入 filterState，面板保持打开（可选第二组）',
      st.sortBy === 'ratioDesc' && st.open, JSON.stringify(st));
    /* [FIX 2026-12-18b] 选完不再自动收起：可直接再选区间，最后点「完成」收起 */
    await p.evaluate(() => {
      const o = document.querySelector('#sfMultiPanel .sf-opt[data-group="range"][data-value="range61_80"]');
      if (o) o.click();
    });
    await sleep(500);
    const st2 = await p.evaluate(() => ({
      sortBy: filterState.sortBy, range: filterState.ratioRange,
      open: !!document.querySelector('#sfMultiPanel.open'),
      hasDone: !!document.querySelector('#sfMultiPanel .sf-multi-done')
    }));
    check('④b 不重开面板即可再选区间（排序 + 区间同时生效，面板仍打开）',
      st2.sortBy === 'ratioDesc' && st2.range === 'range61_80' && st2.open && st2.hasDone, JSON.stringify(st2));
    await p.click('#sfMultiDone');
    await sleep(350);
    check('④c 点「完成」收起排序面板', await p.evaluate(() => !document.querySelector('#sfMultiPanel.open')));

    // ⑤ 短滚动（未到吸顶折叠）不关闭（2026-12-18d 起吸顶折叠会统一收起，见 panel-ux-20261218）
    await clickByBox(p, '#sfMultiBtn');
    check('⑤ 重新打开成功', await p.evaluate(() => !!document.querySelector('#sfMultiPanel.open')));
    await p.evaluate(() => window.scrollBy(0, 40));
    await sleep(500);
    check('⑤ 页面短滚动后排序面板不收起', await p.evaluate(() => !!document.querySelector('#sfMultiPanel.open')));

    check('⑥ 手机无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
    await p.close();
  }

  // ③ 桌面
  {
    const { p, errs } = await boot(b, 1280, 900, fixture);
    await clickByBox(p, '#sfMultiBtn');
    const sortR = await rectOf(p, '#sfMultiPanel.open');
    const btnR = await rectOf(p, '#sfMultiBtn');
    console.log('  桌面 sort:', JSON.stringify(sortR), ' btn:', JSON.stringify(btnR));
    check('③ 桌面：宽 300', !!sortR && sortR.w === 300, sortR && sortR.w);
    check('③ 桌面：左边缘贴住按钮', !!sortR && Math.abs(sortR.left - btnR.left) <= 1,
      (sortR && sortR.left) + ' vs ' + btnR.left);
    check('③ 桌面：面板在按钮下方', !!sortR && sortR.top >= btnR.top, (sortR && sortR.top) + ' vs ' + btnR.top);
    check('⑥ 桌面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
    await p.close();
  }

  await b.close();
  console.log(fails ? `\n❌ ${fails} 项未通过` : '\n✅ 全部通过');
  process.exit(fails ? 1 : 0);
})();
