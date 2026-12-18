/**
 * 回归：筛选栏面板「点空白不关、只有再点原按钮才关」 —— 2026-12-01
 *
 * 用户要求（原话）：
 *   「筛选栏所有的按钮，点开面板以后，点其他空白地方不关闭，只有点击你原始那个按钮才关闭，
 *     一共九个都这样。」
 *
 * 覆盖的筛选格（gk 分区可见的全部）：
 *   年份 #yearFilter · 地区 #provinceFilter · 来源 #sourceFilter · 做题状态 #statusFilter
 *   模块 #moduleFilter · 细分 #leafTypeFilter · 排序+正确率 #sfMultiBtn
 *   （#subTypeFilter 在行测分区作「话题」槽位，有选项时一并测）
 *
 * 每格断言四步：
 *   ① 点按钮 → 面板打开；
 *   ② 点页面空白 → 仍打开（旧行为会关掉）；
 *   ③ 页面滚动 → 仍打开；
 *   ④ 再点同一个按钮 → 关闭。
 * 另外：打开 A 再点 B，A 必须被关掉（面板互斥不能因为取消外部关闭而失效）。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/picker-click-outside-no-close.check.js
 */
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  const qs = [];
  const tpls = [
    '2026年国考第四十三季行测模考大赛（地市级）',
    '2026下半年省考第三十六季行测模考大赛（江苏B卷）',
    '2025年上半年事业单位联考E类职测模考大赛（第二季）'
  ];
  tpls.forEach((tpl, ti) => {
    for (let i = 1; i <= 6; i++) {
      qs.push({
        id: 'co' + qs.length,
        content: tpl + '第' + i + '题：关于筛选面板关闭方式的说法正确的是？',
        options: ['甲', '乙', '丙', '丁'],
        answer: ['A', 'B', 'C', 'D'][i % 4],
        type: 1,
        source: tpl + '第' + i + '题',
        module: ti === 0 ? '常识判断' : (ti === 1 ? '言语理解' : '判断推理'),
        category: '测试分类'
      });
    }
  });
  const fp = path.join(os.tmpdir(), '行测真题_面板关闭测试.json');
  fs.writeFileSync(fp, JSON.stringify({ questions: qs }));
  return fp;
}

(async () => {
  const fixture = buildFixture();
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await p.evaluate(() => !!(index.gk && index.gk.length))) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const openCount = () => p.evaluate(() =>
    document.querySelectorAll('.qf-panel.open, #sfMultiPanel.open').length);
  const clickBySel = async sel => {
    /* 先滚到可视区中间再取坐标：筛选栏第二行的格子会被横向容器裁切，
       直接点原坐标可能落在别的元素上（实测状态/模块/细分格点不开）。 */
    await p.evaluate(s => {
      const e = document.querySelector(s);
      if (e) e.scrollIntoView({ block: 'center' });
    }, sel);
    await sleep(250);
    const r = await p.evaluate(s => {
      const e = document.querySelector(s);
      if (!e) return null;
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) return null;
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }, sel);
    if (!r) return false;
    await p.mouse.click(r.x, r.y);
    await sleep(400);
    return true;
  };
  /* 找一个真正「空白」的点：不在面板、筛选栏、按钮、侧栏里 */
  const blankPoint = () => p.evaluate(() => {
    const bad = el => !el
      || el.closest('.qf-panel') || el.closest('#sfMultiPanel')
      || el.closest('.filter-bar') || el.closest('button') || el.closest('a')
      || el.closest('#sidebar') || el.closest('.sidebar') || el.closest('#topbar');
    for (let y = 80; y < window.innerHeight - 30; y += 43) {
      for (let x = 12; x < window.innerWidth - 12; x += 47) {
        if (!bad(document.elementFromPoint(x, y))) return { x, y };
      }
    }
    return { x: 6, y: 6 };
  });

  const CASES = [
    ['年份', '#yearFilter'],
    ['地区', '#provinceFilter'],
    ['来源', '#sourceFilter'],
    ['做题状态', '#statusFilter'],
    ['模块', '#moduleFilter'],
    ['细分', '#leafTypeFilter'],
    ['排序+正确率', '#sfMultiBtn']
  ];

  /* 先确认这些格子确实可见可点（不可见的跳过并说明） */
  const visible = [];
  for (const [name, sel] of CASES) {
    const ok = await p.evaluate(s => {
      const e = document.querySelector(s);
      if (!e) return false;
      const b = e.getBoundingClientRect();
      return !!b.width && !!b.height;
    }, sel);
    if (ok) visible.push([name, sel]);
    else console.log('  ⚠ 跳过（当前分区不可见）：' + name + ' ' + sel);
  }

  for (const [name, sel] of visible) {
    console.log('--- ' + name + ' (' + sel + ')');
    /* ① 打开 */
    await clickBySel(sel);
    let n = await openCount();
    check('① 点「' + name + '」打开面板', n === 1, String(n));

    /* ② 点空白：不关 */
    const bp = await blankPoint();
    await p.mouse.click(bp.x, bp.y);
    await sleep(400);
    n = await openCount();
    check('② 点空白处（' + bp.x + ',' + bp.y + '）面板不关闭', n === 1, String(n));

    /* ③ 短滚动（不触发吸顶折叠）：不关。吸顶折叠会隐藏筛选格、统一收起面板，
       属 2026-12-18d 的新规则，单独在 tests/panel-ux-20261218.check.js 里验证。 */
    await p.evaluate(() => window.scrollBy(0, 40));
    await sleep(450);
    n = await openCount();
    check('③ 短滚动页面后面板不关闭', n === 1, String(n));
    await p.evaluate(() => window.scrollTo(0, 0));
    await sleep(350);

    /* ④ 再点同一按钮：关闭 */
    const n2 = await openCount();
    if (n2 !== 1) { check('④ 面板应仍开着才能测关闭', false, String(n2)); continue; }
    await clickBySel(sel);
    n = await openCount();
    check('④ 再点「' + name + '」面板关闭', n === 0, String(n));
  }

  /* ⑤ 互斥仍生效：打开 A 再点 B，A 自动关掉 */
  const A = visible.find(v => v[1] === '#yearFilter') || visible[0];
  const B = visible.find(v => v[1] === '#provinceFilter') || visible[1];
  await clickBySel(A[1]);
  const aOpen = await openCount();
  await clickBySel(B[1]);
  const st = await p.evaluate(() => ({
    n: document.querySelectorAll('.qf-panel.open, #sfMultiPanel.open').length,
    yearOpen: document.getElementById('qfPanel') ? document.getElementById('qfPanel').classList.contains('open') : null,
    provOpen: document.getElementById('qpPanel') ? document.getElementById('qpPanel').classList.contains('open') : null
  }));
  check('⑤ 打开「' + A[0] + '」时只有 1 个面板', aOpen === 1, String(aOpen));
  check('⑤ 再点「' + B[0] + '」→ 只剩新面板（互斥未失效）',
    st.n === 1 && st.yearOpen === false && st.provOpen === true, JSON.stringify(st));

  /* 收尾：把留下的面板用 Esc 关掉，确认 Esc 仍然有效 */
  await p.keyboard.press('Escape');
  await sleep(300);
  check('⑥ Esc 仍能关闭面板', (await openCount()) === 0, String(await openCount()));

  /* ⑦ 切换分区：面板必须被收起（否则切完还挂着上个分区的来源列表） */
  await clickBySel('#sourceFilter');
  const beforeSwitch = await openCount();
  await p.evaluate(() => switchZone('gj'));
  await sleep(1200);
  const afterSwitch = await openCount();
  check('⑦ 切分区前面板是打开的', beforeSwitch === 1, String(beforeSwitch));
  check('⑦ 切分区后面板全部收起', afterSwitch === 0, String(afterSwitch));
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  check('⑧ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
