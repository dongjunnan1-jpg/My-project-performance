/**
 * 回归：来源筛选改成自绘面板（单选 + 面板内搜索 + 隐藏 0 题来源）—— 2026-11-26
 *
 * 用户诉求：
 *   ① 点「全部来源」不要「进入编辑」，要和年份/地区一样弹面板；
 *   ② 面板里可以搜索；
 *   ③ 0 题的来源不要显示。
 *
 * 断言：
 *   ① 来源格 pointer-events:none、readonly、无 list 属性（原生下拉与键盘输入都关掉）；
 *   ② 点它能弹出 #qfSourcePanel，位置与年份面板一致（手机居中同宽同左）；
 *   ③ 列表只含有题来源：注入一个 0 题来源后它不出现；每项都带「N题」；
 *   ④ 面板顶部有搜索框，输入关键词后列表只剩匹配项；
 *   ⑤ 点一项 → filterState.source 生效、input.value 同步、题目数变对、面板保持打开（多选）；
 *   ⑥ 再点另一项 → 两个来源并集；点「全部来源」→ 清空；
 *   ⑦ 页面滚动 → 面板不收起（2026-12-01 起滚动只重贴位置）；
 *   ⑧ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-panel.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'source-panel-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 40 题 / 3 个来源：国考 20 题、广东 10 题、江苏 10 题 */
function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达', '数量关系'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < 40) pool.push(q); });
  });
  if (pool.length < 40) return null;
  const groups = [
    ['2024年国家公务员录用考试《行测》（副省）第{n}题', 20],
    ['2024年广东省公务员录用考试《行测》第{n}题', 10],
    ['2024年江苏省公务员录用考试《行测》第{n}题', 10]
  ];
  const out = [];
  let idx = 0;
  groups.forEach(([tpl, n]) => {
    for (let k = 1; k <= n; k++) {
      const c = JSON.parse(JSON.stringify(pool[idx++]));
      c.source = tpl.replace('{n}', String(k));
      c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
      out.push(c);
    }
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_来源面板测试40题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_来源面板测试40题', questionCount: out.length, questions: out }));
  return file;
}

const rectOf = (p, sel) => p.evaluate(s => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) };
}, sel);

const openSourcePanel = async p => {
  await p.evaluate(() => document.getElementById('sourceFilter').scrollIntoView({ block: 'center' }));
  await sleep(250);
  const c = await p.evaluate(() => {
    const r = document.getElementById('sourceFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c.x, c.y);
  await sleep(450);
};

const items = p => p.evaluate(() => {
  const pn = document.querySelector('#qfSourcePanel.open');
  if (!pn) return null;
  return [...pn.querySelectorAll('.qf-opt')].map(o => ({
    v: o.getAttribute('data-v'),
    name: (o.querySelector('.qf-name') || {}).textContent || '',
    cnt: o.querySelector('.qf-cnt') ? Number(String(o.querySelector('.qf-cnt').textContent).replace(/[^\d]/g, '')) : null,
    selected: o.classList.contains('selected')
  }));
});

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 40 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  // ① 原生交互已关闭
  const attr = await p.evaluate(() => {
    const el = document.getElementById('sourceFilter');
    const cs = getComputedStyle(el);
    return { list: el.getAttribute('list'), ro: el.readOnly, pe: cs.pointerEvents, tag: el.tagName };
  });
  console.log('  来源格:', JSON.stringify(attr));
  check('① 已摘掉 list 属性（不出系统候选）', attr.list === null, String(attr.list));
  check('① input 为 readonly（点它不进编辑）', attr.ro === true);
  check('① pointer-events = none（点击交给自绘面板）', attr.pe === 'none', attr.pe);

  // ② 弹出面板 + 与年份面板位置一致
  await openSourcePanel(p);
  const open1 = await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open'));
  check('② 点击来源格弹出 #qfSourcePanel', open1);
  const srcR = await rectOf(p, '#qfSourcePanel.open');
  await p.keyboard.press('Escape');
  await sleep(300);
  await p.evaluate(() => document.getElementById('yearFilter').scrollIntoView({ block: 'center' }));
  await sleep(250);
  const yearC = await p.evaluate(() => {
    const r = document.getElementById('yearFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(yearC.x, yearC.y);
  await sleep(400);
  const yearR = await rectOf(p, '.qf-panel.open');
  console.log('  来源面板:', JSON.stringify(srcR), ' 年份面板:', JSON.stringify(yearR));
  check('② 与年份面板同宽', !!srcR && srcR.w === yearR.w, (srcR && srcR.w) + ' vs ' + yearR.w);
  check('② 与年份面板左边缘一致（居中）', !!srcR && Math.abs(srcR.left - yearR.left) <= 1,
    (srcR && srcR.left) + ' vs ' + yearR.left);
  await p.keyboard.press('Escape');
  await sleep(300);

  // ③ 只列有题来源
  await openSourcePanel(p);
  let list = await items(p);
  console.log('  列表:', JSON.stringify(list.map(i => i.name + '(' + i.cnt + ')')));
  const realSources = list.filter(i => i.v);
  check('③ 列出了 3 个有题来源', realSources.length === 3, realSources.length);
  check('③ 每项都带题数', realSources.every(i => i.cnt !== null && i.cnt > 0),
    JSON.stringify(realSources.map(i => i.cnt)));
  check('③ 首项是「全部来源」且默认选中',
    list[0].v === '' && list[0].selected === true, JSON.stringify(list[0]));

  // 注入一个 0 题来源，重开面板确认不出现
  await p.evaluate(() => {
    window.sourceValues = (window.sourceValues || []).concat(['2019年零题来源测试']);
    window._sourceCount = window._sourceCount || {};
    window._sourceCount['2019年零题来源测试'] = 0;
  });
  await p.keyboard.press('Escape');
  await sleep(250);
  await openSourcePanel(p);
  list = await items(p);
  check('③ 0 题来源不显示', !list.some(i => i.v === '2019年零题来源测试'),
    JSON.stringify(list.map(i => i.v)));

  // ④ 面板内搜索
  const hasSearch = await p.evaluate(() => {
    const el = document.querySelector('#qfSourcePanel.open .qf-search-input');
    if (!el) return false;
    el.value = '江苏';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  });
  await sleep(350);
  const filtered = await items(p);
  console.log('  搜索「江苏」:', JSON.stringify(filtered.map(i => i.name)));
  check('④ 面板顶部有搜索框', hasSearch);
  check('④ 搜索后只剩匹配项',
    filtered.filter(i => i.v).length === 1 && filtered.filter(i => i.v)[0].name.indexOf('江苏') >= 0,
    JSON.stringify(filtered.map(i => i.name)));
  check('④ 搜索时「全部来源」仍在（可一键清除）', filtered.some(i => i.v === ''));

  // ⑤ 选中一项
  const target = filtered.filter(i => i.v)[0].v;
  await p.evaluate(v => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].find(x => x.getAttribute('data-v') === v);
    if (o) o.click();
  }, target);
  await sleep(800);
  const after = await p.evaluate(() => ({
    source: filterState.source,
    inputVal: document.getElementById('sourceFilter').value,
    n: getFiltered().length,
    open: !!document.querySelector('#qfSourcePanel.open')
  }));
  console.log('  选中江苏:', JSON.stringify(after));
  check('⑤ filterState.source 生效', after.source === target, after.source);
  check('⑤ input.value 已同步（其它逻辑仍读它）', after.inputVal === target, after.inputVal);
  check('⑤ 题目数 = 10', after.n === 10, String(after.n));
  /* [FEATURE 2026-12-01] 多选交互：面板保持打开，方便连续勾选 */
  check('⑤ 面板保持打开', after.open === true);

  // ⑥ 多选：清掉搜索词 → 再点另一项 → 并集；点「全部来源」→ 清空
  /* [FEATURE 2026-12-01] 多选下面板不再收起，④ 的搜索词「江苏」还挂着，
     会把候选压到只剩 1 个 —— 先清空搜索再选第二个。 */
  await p.evaluate(() => {
    const el = document.querySelector('#qfSourcePanel.open .qf-search-input');
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(350);
  const list2 = await items(p);
  const second = list2.filter(i => i.v && i.v !== target)[0].v;
  const secondCnt = list2.filter(i => i.v === second)[0].cnt || 0;
  const targetCnt = list2.filter(i => i.v === target)[0].cnt || 0;
  await p.evaluate(v => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].find(x => x.getAttribute('data-v') === v);
    if (o) o.click();
  }, second);
  await sleep(800);
  const multi = await p.evaluate(() => ({
    source: filterState.source,
    inputVal: document.getElementById('sourceFilter').value,
    n: getFiltered().length
  }));
  console.log('  多选第二个:', JSON.stringify(multi));
  check('⑥ 两个来源并集写入', multi.source === target + ',' + second, multi.source);
  check('⑥ 摘要「已选2个来源」', multi.inputVal === '已选2个来源', multi.inputVal);
  check('⑥ 题目数 = 两来源之和 ' + (targetCnt + secondCnt),
    multi.n === targetCnt + secondCnt, String(multi.n));
  const selNow = await items(p);
  check('⑥ 面板里两项都带 selected',
    selNow.filter(i => i.v === target || i.v === second).every(i => i.selected === true),
    JSON.stringify(selNow.filter(i => i.selected).map(i => i.v)));
  await p.evaluate(() => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].find(x => x.getAttribute('data-v') === '');
    if (o) o.click();
  });
  await sleep(800);
  const cleared = await p.evaluate(() => ({
    source: filterState.source,
    n: getFiltered().length,
    inputVal: document.getElementById('sourceFilter').value
  }));
  check('⑥ 点「全部来源」→ source=all、40 题、输入框清空',
    cleared.source === 'all' && cleared.n === 40 && cleared.inputVal === '',
    JSON.stringify(cleared));

  // ⑦ 滚动不收起（2026-12-01 起：点空白、滚页面都不关，只有再点来源格才关）
  await p.keyboard.press('Escape');
  await sleep(250);
  await openSourcePanel(p);
  check('⑦ 重新打开成功', await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open')));
  await p.evaluate(() => window.scrollBy(0, 300));
  await sleep(500);
  check('⑦ 页面滚动后面板不收起', await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open')));
  check('⑦ 滚动后面板仍贴在来源格下方', await p.evaluate(() => {
    const inp = document.getElementById('sourceFilter').getBoundingClientRect();
    const pn = document.querySelector('#qfSourcePanel').getBoundingClientRect();
    return Math.abs(pn.top - (inp.bottom + 6)) <= 3;
  }));

  /* ⑨ 外观：来源格必须和其它筛选格一样带下拉箭头（图标 + caret 两张背景图），
     且左右 padding 要为它们留位。padding 那两条曾被 .mobile-mode 前缀的
     九宫格基础规则压成 0 20px，导致文字贴住左侧图标。 */
  const look = await p.evaluate(() => {
    const cs = getComputedStyle(document.getElementById('sourceFilter'));
    return {
      imgs: (cs.backgroundImage.match(/url\(/g) || []).length,
      padL: cs.paddingLeft, padR: cs.paddingRight,
      pos: cs.backgroundPosition, size: cs.backgroundSize
    };
  });
  check('⑨ 来源格有图标 + 下拉箭头两个背景图', look.imgs === 2, JSON.stringify(look));
  check('⑨ 左右内边距为图标/箭头留位（26px / 22px）',
    look.padL === '26px' && look.padR === '22px', look.padL + ' / ' + look.padR);

  check('⑧ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails ? `\n❌ ${fails} 项未通过` : '\n✅ 全部通过');
  process.exit(fails ? 1 : 0);
})();
