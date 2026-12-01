/**
 * 回归：「全部来源」面板分页（一次 20 条 + 翻页）—— 2026-11-26
 *
 * 用户诉求：来源以后会很多，一次性渲染全部会卡；面板里只显示 20 个，用分页翻。
 *
 * 断言：
 *   ① 45 个来源时，面板首屏只渲染 20 个来源 + 顶部「全部来源」= 21 个 .qf-opt；
 *   ② 分页条可见，文案「第 1 / 3 页」，上一页禁用、下一页可用；
 *   ③ 点下一页 → 第 2 页仍是 20 个，页码 2 / 3，两个按钮都可用；
 *   ④ 点下一页 → 第 3 页只剩 5 个（45 - 40），下一页禁用；
 *   ⑤ 点上一页回第 2 页；
 *   ⑥ 搜索后结果不足 20 条 → 分页条自动隐藏，页码归位；
 *   ⑦ 面板关闭再打开 → 回到第 1 页；
 *   ⑧ 在第 2 页点选一项 → filterState.source 生效、input.value 同步、面板保持打开（多选）；
 *   ⑨ 列表可独立滚动（内容高度 > 可视高度），面板总高不超过 qfPlacePanel 给的 max-height；
 *   ⑩ 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-paginate.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'source-paginate-test');
const N_SRC = 45;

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
  const pool = [];
  ['判断推理', '常识判断', '言语理解与表达', '数量关系'].forEach(mod => {
    (by[mod] || []).forEach(q => { if (pool.length < N_SRC) pool.push(q); });
  });
  if (pool.length < N_SRC) return null;
  const out = pool.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    /* 每个来源名不同 → 45 个独立来源。
       注意结尾不能是「第N题」：renderAll 里的 cleanSrc 会把「第\d+题$」整段剥掉，
       45 条会合并成 1 条（我第一次就是被这条规则骗了，误以为搜索坏了）。 */
    c.source = '2024年国家公务员录用考试《行政职业能力测验》（副省级网友回忆版）第'
      + String(i + 1).padStart(2, '0') + '期';
    c.questionMeta = Object.assign({}, c.questionMeta, { correctRatio: 70 });
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_来源分页测试45题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_来源分页测试45题', questionCount: out.length, questions: out }));
  return file;
}

const panelState = p => p.evaluate(() => {
  const pn = document.querySelector('#qfSourcePanel.open');
  if (!pn) return null;
  const list = pn.querySelector('.qf-slist');
  const pager = pn.querySelector('.qf-spager');
  const opts = [...list.querySelectorAll('.qf-opt')];
  const names = opts.map(o => (o.querySelector('.qf-name') || {}).textContent || '');
  const pgBtns = [...pager.querySelectorAll('.qf-pgbtn')];
  return {
    optCount: opts.length,
    realCount: names.filter(n => n !== '全部来源').length,
    names: names,
    firstReal: names.filter(n => n !== '全部来源')[0] || null,
    lastReal: names.filter(n => n !== '全部来源').slice(-1)[0] || null,
    pagerShown: pager.classList.contains('on') && getComputedStyle(pager).display !== 'none',
    pagerText: (pager.querySelector('.qf-pginfo') || {}).textContent || '',
    prevDisabled: pgBtns[0] ? pgBtns[0].disabled : null,
    nextDisabled: pgBtns[1] ? pgBtns[1].disabled : null,
    listScrollable: list.scrollHeight > list.clientHeight + 2,
    panelH: Math.round(pn.getBoundingClientRect().height),
    maxH: parseInt(getComputedStyle(pn).maxHeight, 10) || null
  };
});

const openPanel = async p => {
  await p.evaluate(() => document.getElementById('sourceFilter').scrollIntoView({ block: 'center' }));
  await sleep(250);
  const c = await p.evaluate(() => {
    const r = document.getElementById('sourceFilter').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(c.x, c.y);
  await sleep(450);
};

const clickPager = async (p, which) => {
  const c = await p.evaluate(w => {
    const b = document.querySelector('#qfSourcePanel.open .qf-spager .qf-pgbtn[data-pg="' + w + '"]');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, which);
  if (!c) return false;
  await p.mouse.click(c.x, c.y);
  await sleep(300);
  return true;
};

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足 ' + N_SRC + ' 道：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(n => getZoneQuestions('gk', '__all__').length >= n, N_SRC)) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  const srcCount = await p.evaluate(() => (window.sourceValues || []).length);
  console.log('  来源总数:', srcCount);

  // ① 首屏只 20 条
  await openPanel(p);
  let s = await panelState(p);
  if (!s) { console.error('面板未打开'); process.exit(1); }
  console.log('  第1页:', JSON.stringify({ opt: s.optCount, real: s.realCount, text: s.pagerText }));
  check('① 首屏只渲染 20 个来源（+「全部来源」）', s.realCount === 20 && s.optCount === 21,
    s.realCount + ' / ' + s.optCount);
  check('① 第 1 条是 01 期来源', String(s.firstReal).indexOf('01期') > -1, s.firstReal);

  // ② 分页条
  check('② 分页条可见', s.pagerShown === true);
  check('② 页码文案 第 1 / 3 页', s.pagerText.replace(/\s/g, '') === '第1/3页', s.pagerText);
  check('② 第 1 页「上一页」禁用', s.prevDisabled === true);
  check('② 第 1 页「下一页」可用', s.nextDisabled === false);

  // ⑨ 滚动与高度
  check('⑨ 列表可独立滚动（20 条超出可视高度）', s.listScrollable === true);
  check('⑨ 面板高度不超 max-height', s.maxH === null || s.panelH <= s.maxH + 1, s.panelH + ' / ' + s.maxH);

  // ⑪ 长来源名完整显示（不截断、不省略、允许换行）
  const fit = await p.evaluate(() => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].filter(x => x.getAttribute('data-v'))[0];
    const nm = o.querySelector('.qf-name');
    const cs = getComputedStyle(nm);
    return {
      text: nm.textContent,
      lines: Math.round(nm.getBoundingClientRect().height / parseFloat(cs.lineHeight)),
      truncated: nm.scrollWidth > nm.clientWidth + 1 || nm.scrollHeight > nm.clientHeight + 1,
      ellipsis: cs.textOverflow, ws: cs.whiteSpace
    };
  });
  console.log('  长名:', JSON.stringify(fit));
  check('⑪ 长来源名显示为多行完整文本', fit.lines >= 2 && !fit.truncated, fit.lines + ' 行 / 截断=' + fit.truncated);
  check('⑪ 没有省略号截断（text-overflow≠ellipsis、允许换行）',
    fit.ellipsis !== 'ellipsis' && fit.ws !== 'nowrap', fit.ellipsis + ' / ' + fit.ws);

  // ⑫ 手机搜索框字号 ≥16px（iOS 聚焦不会自动放大整页）
  const fs = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#qfSourcePanel.open .qf-search-input')).fontSize));
  check('⑫ 手机搜索框字号 ≥16px（避免 iOS 聚焦放大导致「点不了」）', fs >= 16, fs + 'px');

  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-来源分页-第1页.png') });

  // ③ 下一页
  check('③ 点到「下一页」', await clickPager(p, 'next'));
  s = await panelState(p);
  console.log('  第2页:', JSON.stringify({ opt: s.optCount, real: s.realCount, text: s.pagerText }));
  check('③ 第 2 页仍是 20 个来源', s.realCount === 20, s.realCount);
  check('③ 页码 第 2 / 3 页', s.pagerText.replace(/\s/g, '') === '第2/3页', s.pagerText);
  check('③ 第 2 页两个按钮都可用', s.prevDisabled === false && s.nextDisabled === false);
  check('③ 第 2 页首条是 21 期来源', String(s.firstReal).indexOf('21期') > -1, s.firstReal);
  check('③ 翻页后列表回到顶部', await p.evaluate(() =>
    document.querySelector('#qfSourcePanel.open .qf-slist').scrollTop === 0));

  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261126-来源分页-第2页.png') });

  // ④ 第 3 页（残页）
  await clickPager(p, 'next');
  s = await panelState(p);
  console.log('  第3页:', JSON.stringify({ opt: s.optCount, real: s.realCount, text: s.pagerText }));
  check('④ 第 3 页只剩 5 个来源', s.realCount === 5, s.realCount);
  check('④ 页码 第 3 / 3 页', s.pagerText.replace(/\s/g, '') === '第3/3页', s.pagerText);
  check('④ 第 3 页「下一页」禁用', s.nextDisabled === true);

  // ⑤ 上一页
  await clickPager(p, 'prev');
  s = await panelState(p);
  check('⑤ 上一页回到第 2 页', s.pagerText.replace(/\s/g, '') === '第2/3页' && s.realCount === 20, s.pagerText);

  // ⑧ 在第 2 页选一项
  const picked = await p.evaluate(() => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')]
      .filter(x => x.getAttribute('data-v'))[0];
    const name = o.querySelector('.qf-name').textContent;
    const r = o.getBoundingClientRect();
    return { name: name, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await p.mouse.click(picked.x, picked.y);
  await sleep(400);
  const after = await p.evaluate(() => ({
    src: filterState.source,
    val: document.getElementById('sourceFilter').value,
    open: !!document.querySelector('#qfSourcePanel.open'),
    cnt: filteredQuestions.length
  }));
  console.log('  选中:', picked.name, '→', JSON.stringify(after));
  check('⑧ 第 2 页选中的来源写入 filterState', after.src === picked.name, after.src);
  check('⑧ 下拉格文案同步', after.val === picked.name, after.val);
  /* [FEATURE 2026-12-01] 多选交互：选完面板保持打开 */
  check('⑧ 选完面板保持打开', after.open === true);

  // ⑥ 搜索 → 分页条隐藏（⑧ 后面板还开着，先点空白收起再重开）
  await p.evaluate(() => { filterState.source = 'all'; document.getElementById('sourceFilter').value = ''; renderQuestions(); });
  await sleep(300);
  await p.mouse.click(5, 5);
  await sleep(250);
  await openPanel(p);
  let s1 = await panelState(p);
  check('⑥ 重开后回到第 1 页', s1.pagerText.replace(/\s/g, '') === '第1/3页', s1.pagerText);
  await p.evaluate(() => {
    const el = document.querySelector('#qfSourcePanel.open .qf-search-input');
    el.value = '01期';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(300);
  s1 = await panelState(p);
  console.log('  搜索后:', JSON.stringify({ real: s1.realCount, pager: s1.pagerShown, text: s1.pagerText }));
  check('⑥ 搜索命中 1 条', s1.realCount === 1, s1.realCount);
  check('⑥ 结果不足 20 条时分页条隐藏', s1.pagerShown === false);

  // ⑦ 关闭再打开 → 第 1 页、搜索框清空
  await p.evaluate(() => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
  await sleep(250);
  await openPanel(p);
  const s2 = await panelState(p);
  const kw = await p.evaluate(() => document.querySelector('#qfSourcePanel.open .qf-search-input').value);
  check('⑦ 重开回到第 1 页', s2.pagerText.replace(/\s/g, '') === '第1/3页', s2.pagerText);
  check('⑦ 重开搜索框已清空', kw === '', JSON.stringify(kw));

  // ⑬ 搜索框聚焦时，页面滚动 / 视口变化不关面板（真机键盘弹起的表现）
  await p.evaluate(() => document.querySelector('#qfSourcePanel.open .qf-search-input').focus());
  await sleep(200);
  const openedBefore = await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open'));
  await p.evaluate(() => {
    const i = document.querySelector('#qfSourcePanel.open .qf-search-input');
    i.focus();
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
  });
  await sleep(300);
  const openedAfter = await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open'));
  check('⑬ 搜索框聚焦时滚动/尺寸变化不关面板', openedBefore && openedAfter,
    openedBefore + ' → ' + openedAfter);

  // ⑭ 失焦后页面滚动仍会收起（保留原有「滚页面收面板」行为）
  await p.evaluate(() => {
    document.querySelector('#qfSourcePanel.open .qf-search-input').blur();
    window.dispatchEvent(new Event('scroll'));
  });
  await sleep(300);
  check('⑭ 失焦后滚动仍会收起面板',
    !(await p.evaluate(() => !!document.querySelector('#qfSourcePanel.open'))));

  // ⑩ 无报错
  check('⑩ 全程无 JS 报错', errs.length === 0, errs.join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
