/**
 * 回归：来源面板「全选结果」只选当前搜索结果 —— 2026-12-01
 *
 * 背景（用户原话）：
 *   「我搜索某一个关键词，它显示出来这些全部来源……我不想一个一个点，
 *     增加一个搜索出来这些可以增加一个全选的按钮……我要的是我搜索这个关键词，
 *     它显示出来这些来源，我可以一键全选。」
 *
 * 规则：
 *   ① 没有关键词时不出现该按钮（避免变回「一键全选所有来源」）；
 *   ② 有关键词时按钮在，文案带命中项数；
 *   ③ 点击 = 把当前关键词命中的**全部**来源并入已选集合（跨分页，不只当前 20 条），
 *      已选的其他来源原样保留；
 *   ④ 命中项全部已选时，按钮变「取消选中结果」，点击只移除这批命中项；
 *   ⑤ 全程面板保持打开、筛选栏摘要与题目数同步。
 *
 * 夹具：44 题 / 29 个来源，导入 gk 分区
 *   A 国考模考 6 · B 江苏省考模考 5 · C 浙江省考模考 4 · D 事业单位职测模考 4
 *   E1..E25 「行测真题卷第N套」各 1 题（用来验证跨页全选：25 项 > 单页 20 项）
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/source-select-all-filtered.check.js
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

const SRC_A = '2026年国考第四十三季行测模考大赛（地市级）';
const SRC_B = '2026下半年省考第三十六季行测模考大赛（江苏B卷）';
const SRC_C = '2026下半年省考第三十七季行测模考大赛（浙江A卷）';
const SRC_D = '2025年上半年事业单位联考E类职测模考大赛（第二季）';
const SRC_E = n => '2026年行测真题卷第' + n + '套';
const N_E = 25;
const N = { A: 6, B: 5, C: 4, D: 4, E: N_E };

function buildFixture() {
  const qs = [];
  const mk = (tpl, n) => {
    for (let i = 1; i <= n; i++) {
      qs.push({
        id: 'sa' + qs.length,
        content: tpl + '第' + i + '题：下列说法正确的是？',
        options: ['甲', '乙', '丙', '丁'],
        answer: 'A',
        type: 1,
        source: tpl + '第' + i + '题'
      });
    }
  };
  mk(SRC_A, N.A); mk(SRC_B, N.B); mk(SRC_C, N.C); mk(SRC_D, N.D);
  for (let i = 1; i <= N_E; i++) mk(SRC_E(i), 1);
  const fp = path.join(os.tmpdir(), '行测真题_来源全选结果测试.json');
  fs.writeFileSync(fp, JSON.stringify({ questions: qs }));
  return fp;
}

(async () => {
  const fixture = buildFixture();
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await p.evaluate(() => !!(index.gk && index.gk.length))) break;
  }
  check('夹具已导入 gk 分区', (await p.evaluate(() => index.gk.length)) === 1);
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const openPanel = () => p.evaluate(() => {
    const inp = document.getElementById('sourceFilter');
    const r = inp.getBoundingClientRect();
    document.getElementById('filterBar').dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 }));
  });
  const st = () => p.evaluate(() => {
    const act = document.querySelector('#qfSourcePanel .qf-sact');
    const btn = document.querySelector('#qfSourcePanel .qf-selall');
    return {
      open: !!document.querySelector('#qfSourcePanel.open'),
      actOn: !!(act && act.classList.contains('on')),
      btnText: btn ? btn.textContent.trim() : '',
      src: filterState.source,
      val: document.getElementById('sourceFilter').value,
      n: getFiltered().length,
      opts: [...document.querySelectorAll('#qfSourcePanel .qf-opt')].map(x => x.getAttribute('data-v') || '').filter(Boolean),
      pagerOn: !!document.querySelector('#qfSourcePanel .qf-spager.on')
    };
  });
  const search = async kw => {
    await p.fill('#qfSourcePanel .qf-search-input', kw);
    await sleep(350);
  };
  const clickAct = async () => {
    await p.evaluate(() => {
      const btn = document.querySelector('#qfSourcePanel .qf-selall');
      if (btn) btn.click();
    });
    await sleep(700);
  };

  const TOTAL = N.A + N.B + N.C + N.D + N.E;   // 44

  // ---------- ① 无关键词：按钮不出现 ----------
  await openPanel();
  await sleep(400);
  let s = await st();
  check('① 来源面板已打开', s.open === true, JSON.stringify({ open: s.open }));
  check('① 无关键词时「全选结果」不出现', s.actOn === false && s.btnText === '', JSON.stringify(s.btnText));

  // ---------- ② 搜「省考」→ 命中 2 项，一键全选 ----------
  await search('省考');
  s = await st();
  check('② 搜「省考」命中 2 个来源', s.opts.length === 2, JSON.stringify(s.opts));
  check('② 按钮出现且带项数', s.actOn === true && /全选结果\s*·\s*2\s*项/.test(s.btnText), s.btnText);

  await clickAct();
  s = await st();
  check('② 点「全选结果」→ 只选这 2 个来源',
    s.src.split(',').sort().join('|') === [SRC_B, SRC_C].sort().join('|') && s.n === N.B + N.C,
    JSON.stringify({ src: s.src, n: s.n }));
  check('② 摘要「已选2个来源」', s.val === '已选2个来源', s.val);
  check('② 面板保持打开', s.open === true);
  check('② 按钮翻转为「取消选中结果 · 2 项」',
    /取消选中结果\s*·\s*2\s*项/.test(s.btnText), s.btnText);

  // ---------- ③ 再搜「模考」→ 命中 4 项，全选为并集（保留已选的 2 项） ----------
  await search('模考');
  s = await st();
  check('③ 搜「模考」命中 4 个来源', s.opts.length === 4, JSON.stringify(s.opts));
  check('③ 已选满时按钮应为「全选」（仍有 2 项未选）', /全选结果/.test(s.btnText), s.btnText);

  await clickAct();
  s = await st();
  const four = [SRC_A, SRC_B, SRC_C, SRC_D];
  check('③ 全选后 4 个模考来源都在（不覆盖原有勾选）',
    four.every(v => s.src.split(',').indexOf(v) >= 0) && s.src.split(',').length === 4,
    s.src);
  check('③ 题目数 = 6+5+4+4 = 19', s.n === 19, String(s.n));

  // ---------- ④ 取消：只移除命中的这批 ----------
  await search('事业单位');
  s = await st();
  check('④ 搜「事业单位」命中 1 项且已选中', s.opts.length === 1 && /取消选中结果/.test(s.btnText), s.btnText);
  await clickAct();
  s = await st();
  check('④ 取消后剩 3 个来源、15 题',
    s.src.split(',').length === 3 && s.n === N.A + N.B + N.C, JSON.stringify({ src: s.src, n: s.n }));
  check('④ 取消的是事业单位卷',
    s.src.indexOf(SRC_D) < 0 && s.src.indexOf(SRC_A) >= 0, s.src);

  // ---------- ⑤ 跨页全选：25 项 > 单页 20 ----------
  await search('真题卷');
  s = await st();
  check('⑤ 搜「真题卷」命中 25 个来源', s.opts.length === 20 && s.pagerOn === true,
    JSON.stringify({ opts: s.opts.length, pager: s.pagerOn }));
  await clickAct();
  s = await st();
  const selArr = s.src.split(',');
  check('⑤ 跨页全选 25 项全部进集合（共 28 个来源）', selArr.length === 28, String(selArr.length));
  check('⑤ 最后一页的来源也选上了（第25套）', s.src.indexOf(SRC_E(N_E)) >= 0);
  check('⑤ 题目数 = 15+25 = 40', s.n === 15 + N.E, String(s.n));

  // ---------- ⑥ 清空：点「全部来源」 ----------
  await p.evaluate(() => {
    const o = [...document.querySelectorAll('#qfSourcePanel.open .qf-opt')].find(x => x.getAttribute('data-v') === '');
    if (o) o.click();
  });
  await sleep(700);
  s = await st();
  check('⑥ 点「全部来源」→ 复位全部 44 题',
    s.src === 'all' && s.n === TOTAL && s.val === '', JSON.stringify({ src: s.src, n: s.n }));

  // ---------- ⑦ 清空关键词 → 按钮收起 ----------
  await search('');
  s = await st();
  check('⑦ 关键词清空后按钮收起', s.actOn === false && s.btnText === '', JSON.stringify(s.btnText));
  check('⑦ 面板仍打开', s.open === true);

  check('⑧ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
