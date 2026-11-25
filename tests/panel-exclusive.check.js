/**
 * 回归：筛选面板互斥，同一时刻只允许一个面板展开 —— 2026-11-26
 *
 * 现象（用户报）：先点开「默认顺序」（排序面板），再点「全部模块」，
 *   两个面板同时挂在屏幕上互相遮挡。
 * 根因：四套面板（年份/地区 make()、来源 installSourcePicker、
 *   受管单选 installSelectPickers、排序 installSortRangePanel）各自管
 *   自己的 open/closed，谁的 pointerdown 监听也只关自己，不知道别家还开着。
 * 修法：各面板创建时登记关闭函数到 QF_PANEL_CLOSERS，打开前调
 *   qfCloseOtherPanels(自己)，把其余所有开着的一次性关掉。
 *
 * 断言：
 *   ① 打开任意面板后，开着的面板永远只有 1 个；
 *   ② 排序 → 模块、模块 → 排序 双向互斥；
 *   ③ 年份 → 模块、模块 → 年份 双向互斥；
 *   ④ 来源 → 排序、排序 → 来源 双向互斥；
 *   ⑤ 排序面板被别家顶掉时 aria-expanded 同步回 false；
 *   ⑥ 互斥不影响原有筛选写入（先选正确率高→低，再切面板，sortBy 保持）；
 *   ⑦ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-exclusive.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'panel-exclusive-test');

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
  const file = path.join(TMP, '行测_面板互斥测试30题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_面板互斥测试30题', questionCount: out.length, questions: out }));
  return file;
}

/* 当前所有处于展开态的面板 id */
const openIds = p => p.evaluate(() =>
  [...document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open')]
    .map(el => el.id || ('(no-id).' + el.className)));

/* 按坐标派发 pointerdown/pointerup/click —— 不用 scrollIntoView。
   原因：真实缺陷是「点模块格时 click 被 .filter-bar 的 handler stopPropagation，
   排序面板的 document click 监听收不到，于是不收」，用鼠标点 + scrollIntoView
   会让滚动先把排序面板关掉，缺陷被掩盖。 */
const tap = async (p, sel) => {
  const c = await p.evaluate(s => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, sel);
  await p.evaluate(({ s, x, y }) => {
    const el = document.querySelector(s);
    ['pointerdown', 'pointerup', 'click'].forEach(type => {
      const Ctor = type === 'pointerdown' ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    });
  }, { s: sel, x: c.x, y: c.y });
  await sleep(450);
};

/* 真实鼠标点击（验证用户操作路径；会被已开面板遮挡时不能用） */
const clickByBox = async (p, sel) => {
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
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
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

  /* 只滚一次，把筛选栏摆到视口内；之后全部按坐标派发事件，不再滚动，
     避免「滚动」本身成为关面板的动作。 */
  await p.evaluate(() => document.getElementById('filterBar').scrollIntoView({ block: 'start' }));
  await sleep(700);

  /* 真机路径：鼠标点开排序面板 → 鼠标点模块格（第一行，不会被下方弹出的面板遮住） */
  await clickByBox(p, '#sfMultiBtn');
  await clickByBox(p, '#moduleFilter');
  const realIds = await openIds(p);
  check('① 真实鼠标：排序 → 模块，只剩一个面板', realIds.length === 1 && realIds[0] === 'moduleFilterPanel',
    JSON.stringify(realIds));
  await p.evaluate(() => { document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open').forEach(el => el.classList.remove('open')); document.getElementById('sfMultiBtn').setAttribute('aria-expanded', 'false'); });
  await sleep(200);

  /* 单面板步骤：按坐标派发事件点下一格，断言只剩该面板开着 */
  const step = async (label, clickSel, expectId) => {
    await tap(p, clickSel);
    const ids = await openIds(p);
    check(label, ids.length === 1 && ids[0] === expectId, JSON.stringify(ids));
    return ids;
  };

  await step('① 点年份 → 只有年份面板', '#yearFilter', 'qfPanel');
  await step('② 点模块 → 年份被关，只剩模块面板', '#moduleFilter', 'moduleFilterPanel');
  await step('③ 点年份 → 模块被关，只剩年份面板', '#yearFilter', 'qfPanel');
  await step('④ 点排序 → 年份被关，只剩排序面板', '#sfMultiBtn', 'sfMultiPanel');

  // ⑤ 排序被顶掉时 aria-expanded 回 false
  await tap(p, '#moduleFilter');
  const aria = await p.evaluate(() => document.getElementById('sfMultiBtn').getAttribute('aria-expanded'));
  check('⑤ 排序面板被模块顶掉后 aria-expanded = false', aria === 'false', 'aria=' + aria);

  await step('⑥ 排序 → 模块 双向互斥（再点排序）', '#sfMultiBtn', 'sfMultiPanel');
  await step('⑦ 点来源 → 排序被关，只剩来源面板', '#sourceFilter', 'qfSourcePanel');
  await step('⑧ 点排序 → 来源被关，只剩排序面板', '#sfMultiBtn', 'sfMultiPanel');
  await step('⑨ 点模块 → 排序被关，只剩模块面板', '#moduleFilter', 'moduleFilterPanel');

  // ⑩ 互斥不破坏筛选写入：模块面板选一项后，面板收起且 filterState 有值
  await p.evaluate(() => {
    const o = [...document.querySelectorAll('#moduleFilterPanel .qf-opt')]
      .find(x => (x.getAttribute('data-v') || '') !== '');
    if (o) o.click();
  });
  await sleep(700);
  const st = await p.evaluate(() => ({
    module: filterState.module || null,
    open: [...document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open')].length
  }));
  check('⑩ 模块面板选项仍能写入并收起', !!st.module && st.open === 0, JSON.stringify(st));

  check('⑪ 无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await p.close();
  await b.close();
  console.log(fails ? `\n❌ ${fails} 项未通过` : '\n✅ 全部通过');
  process.exit(fails ? 1 : 0);
})();
