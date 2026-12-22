/**
 * 回归 2026-12-23：申论/综应试卷卡列表的「行内完整题卡」按需渲染（修 iOS 后台恢复重载崩溃页）
 *
 * 背景：每页 20 套试卷，旧实现把 100+ 道题的完整题卡（材料/答案/解析/81 个笔记框/166 张图）
 * 全部预渲染进 DOM（申论 2025 实测 26,614 节点），iOS 后台回收后重载内存峰值过高，
 * Safari 显示「A problem repeatedly occurred」。
 *
 * 断言：
 *  L1 首屏列表只有紧凑题行：题卡/笔记框/图片均未进入 DOM，DOM 节点数大幅下降；
 *  L2 点击题行展开后才插入完整题卡（材料 + 题目 + 笔记框）；
 *  L3 展开后复制按钮（MutationObserver 挂载）仍自动出现在题头；
 *  L4 其它未展开行仍为空；
 *  L5 收起再展开不重复插入（幂等）；
 *  L6 程序化 row.open=true 同样触发注入（toggle 路径）；
 *  L7 综应列表同样懒渲染、展开正常；
 *  L8 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-lazy-detail-20261223.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const KU = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库';
const FX_SL = path.join(KU, '申论总库', '申论_2025_64卷.json');
const FX_ZY = path.join(KU, '综应题目', '综应_全地区_带材料_合并_1379题.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

async function loadList(b, fx, zone) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1000);
  await p.setInputFiles('#fileInput', [fx]);
  for (let i = 0; i < 120; i++) { await sleep(300); if (await p.evaluate(z => { try { return getZoneQuestions(z, '__all__').length > 0; } catch (e) { return false; } }, zone)) break; }
  await p.evaluate(() => essaySetView('list'));
  for (let i = 0; i < 80; i++) { await sleep(300); if (await p.evaluate(() => document.querySelectorAll('#content .essay-row').length > 0)) break; }
  await sleep(1200);
  return { ctx, p, errs };
}

(async () => {
  if (!fs.existsSync(FX_SL) || !fs.existsSync(FX_ZY)) { console.error('缺题库文件'); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });

  /* ============ 申论 ============ */
  const { ctx, p, errs } = await loadList(b, FX_SL, 'sl');
  const base = await p.evaluate(() => {
    const c = document.getElementById('content');
    const details = Array.from(c.querySelectorAll('.essay-row-detail'));
    return {
      groups: c.querySelectorAll('.essay-paper-group').length,
      rows: c.querySelectorAll('.essay-row').length,
      details: details.length,
      emptyDetails: details.filter(d => d.innerHTML === '' && !d.firstElementChild).length,
      papers: c.querySelectorAll('.essay-paper').length,
      textareas: c.querySelectorAll('textarea').length,
      imgs: c.querySelectorAll('img').length,
      contentNodes: c.getElementsByTagName('*').length,
      allNodes: document.getElementsByTagName('*').length
    };
  });
  check('L1 首屏列表只渲染紧凑题行：题卡/笔记框/图片都不在 DOM，节点数 ≤ 3000',
    base.groups === 20 && base.rows > 40 && base.details === base.rows && base.emptyDetails === base.rows &&
    base.papers === 0 && base.textareas === 0 && base.imgs === 0 && base.contentNodes < 1500 && base.allNodes < 6500,
    JSON.stringify(base));

  /* 点击第一行题行 summary → 注入完整题卡 */
  await p.locator('#content .essay-row > summary').first().click();
  await sleep(600);
  const opened = await p.evaluate(() => {
    const row = document.querySelector('#content .essay-row');
    const detail = row ? row.querySelector('.essay-row-detail') : null;
    const paper = detail ? detail.querySelector('.essay-paper') : null;
    const title = paper ? paper.querySelector('.q-title') : null;
    return {
      open: !!(row && row.open),
      ready: !!(row && row.dataset.detailReady === '1'),
      hasPaper: !!paper,
      hasSplit: !!(detail && detail.querySelector('.essay-split')),
      hasNote: !!(detail && detail.querySelector('.essay-note-input')),
      noteW: detail ? (detail.querySelector('.essay-note-input') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width : 0,
      copyBtn: !!(title && title.querySelector('.q-copy-btn')),
      detailH: detail ? Math.round(detail.getBoundingClientRect().height) : 0,
      emptyOthers: Array.from(document.querySelectorAll('#content .essay-row')).slice(1).every(r => r.querySelector('.essay-row-detail').innerHTML === ''),
      papersAll: document.querySelectorAll('#content .essay-paper').length
    };
  });
  check('L2 展开第一行才插入完整题卡（材料分栏 + 笔记框有宽度）',
    opened.open && opened.ready && opened.hasPaper && opened.hasSplit && opened.hasNote && opened.noteW > 100 && opened.detailH > 120,
    JSON.stringify({ open: opened.open, ready: opened.ready, hasPaper: opened.hasPaper, hasSplit: opened.hasSplit, hasNote: opened.hasNote, noteW: opened.noteW, detailH: opened.detailH }));
  check('L3 展开后复制按钮仍自动挂到题头（MutationObserver 生效）', opened.copyBtn, String(opened.copyBtn));
  check('L4 其它未展开行仍为空、页面只存在 1 张题卡', opened.emptyOthers && opened.papersAll === 1, 'papers=' + opened.papersAll);

  /* 收起 → 再展开：不重复注入 */
  await p.locator('#content .essay-row > summary').first().click(); await sleep(150);
  await p.locator('#content .essay-row > summary').first().click(); await sleep(250);
  const reopened = await p.evaluate(() => {
    const row = document.querySelector('#content .essay-row');
    const detail = row.querySelector('.essay-row-detail');
    return { open: row.open, papers: detail.querySelectorAll('.essay-paper').length, notes: detail.querySelectorAll('.essay-note-input').length, htmlLen: detail.innerHTML.length };
  });
  check('L5 收起再展开幂等：仍只有 1 张题卡 / 1 个笔记框',
    reopened.open && reopened.papers === 1 && reopened.notes === 1 && reopened.htmlLen > 1000, JSON.stringify(reopened));

  /* 程序化 open=true（toggle 路径） */
  await p.evaluate(() => { const rows = document.querySelectorAll('#content .essay-row'); rows[1].open = true; });
  await sleep(400);
  const prog = await p.evaluate(() => {
    const row = document.querySelectorAll('#content .essay-row')[1];
    const detail = row.querySelector('.essay-row-detail');
    return { open: row.open, ready: row.dataset.detailReady === '1', papers: detail.querySelectorAll('.essay-paper').length, notes: detail.querySelectorAll('.essay-note-input').length };
  });
  check('L6 程序化 row.open=true 同样注入题卡', prog.open && prog.ready && prog.papers === 1 && prog.notes === 1, JSON.stringify(prog));
  check('L8 申论全程无 JS 报错', errs.length === 0, errs.join(' | '));
  await ctx.close();

  /* ============ 综应 ============ */
  const zy = await loadList(b, FX_ZY, 'zy');
  const zyBase = await zy.p.evaluate(() => {
    const c = document.getElementById('content');
    return {
      groups: c.querySelectorAll('.essay-paper-group').length,
      rows: c.querySelectorAll('.essay-row').length,
      emptyDetails: Array.from(c.querySelectorAll('.essay-row-detail')).filter(d => d.innerHTML === '').length,
      textareas: c.querySelectorAll('textarea').length,
      contentNodes: c.getElementsByTagName('*').length
    };
  });
  await zy.p.locator('#content .essay-row > summary').first().click(); await sleep(500);
  const zyOpen = await zy.p.evaluate(() => {
    const row = document.querySelector('#content .essay-row');
    const detail = row ? row.querySelector('.essay-row-detail') : null;
    return { open: !!(row && row.open), paper: !!(detail && detail.querySelector('.essay-paper')), note: !!(detail && detail.querySelector('.essay-note-input')), grid: !!(detail && detail.querySelector('.essay-split')), h: detail ? Math.round(detail.getBoundingClientRect().height) : 0 };
  });
  check('L7 综应列表同样懒渲染：首屏 0 笔记框、节点 ≤ 3000；展开后出现分栏题卡与笔记框',
    zyBase.groups === 20 && zyBase.emptyDetails === zyBase.rows && zyBase.textareas === 0 && zyBase.contentNodes < 1500 &&
    zyOpen.open && zyOpen.paper && zyOpen.note && zyOpen.grid && zyOpen.h > 100,
    JSON.stringify({ base: zyBase, open: zyOpen }));
  check('L8 综应全程无 JS 报错', zy.errs.length === 0, zy.errs.join(' | '));
  await zy.ctx.close();

  await b.close();
  console.log(fails ? '\n共 ' + fails + ' 项失败' : '\n全部通过');
  process.exit(fails ? 1 : 0);
})();
