/* 2026-12-23 面试分区（ms）正文按需加载 + 全文搜索流式扫描 + 翻页释放回归
 * 背景：面试库 43 文件 / 113.5MB，旧实现 filtersNeedBody() 对 ms 返回 true ⇒ 进分区/刷新
 *   把全部文件正文一次性读入（CDP JS 堆 ~100MB）；且视图记录只带标量导致面试全文搜索只命中当前页。
 * 本测试用 4 个真实面试文件（上海504 / 云南466 / 吉林237 / 广州85）验证：
 *   A 进分区只加载当前页涉及文件，不再全量加载；DOM 正常 20 张题卡
 *   B 翻页后只保留当前页记录挂载（_viewBound<=20）与非当前页文件释放
 *   C 全文搜索（题干关键词、审题指导/示范答题解析关键词）都能命中非当前页题目，且不缓存 _searchText
 *   D 清空搜索恢复全部题目；无 JS 报错
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ms-lazy-body-search-20261223.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const BANK = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/面试总库';
const FILES = ['面试_上海_504题.json', '面试_云南_466题.json', '面试_吉林_237题.json', '面试_广州_85题.json'];
const TOTAL = 504 + 466 + 237 + 85; // 1292
const KW_CONTENT = '一群老人在排练舞蹈';       // 仅在 吉林_237 的第 201 题题干
const KW_ANALYSIS = '水滴直播分享课堂画面';     // 仅在 云南_466 的第 201 题示范答题解析
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext({ viewport: { width: 414, height: 896 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1000);

  for (let i = 0; i < FILES.length; i++) {
    await p.setInputFiles('#fileInput', [path.join(BANK, FILES[i])]);
    for (let t = 0; t < 150; t++) {
      await sleep(300);
      const n = await p.evaluate(() => (typeof index === 'object' && index.ms) ? index.ms.length : 0);
      if (n >= i + 1) break;
    }
  }
  // 进入面试分区并等待渲染完成
  await p.evaluate(() => switchZone('ms'));
  for (let t = 0; t < 120; t++) {
    await sleep(250);
    const ok = await p.evaluate(() => document.querySelectorAll('#content article.mian-shi-question').length === 20 && filteredQuestions.length === 1292);
    if (ok) break;
  }
  const snap = () => p.evaluate(() => {
    const recs = getZoneQuestions('ms', '__all__');
    const loaded = Object.keys(db.ms || {}).filter(f => db.ms[f] && db.ms[f]._bodyReleased !== true);
    return {
      recs: recs.length,
      shown: filteredQuestions.length,
      cards: document.querySelectorAll('#content article.mian-shi-question').length,
      firstCard: (document.querySelector('#content article.mian-shi-question .q-content') || {}).textContent || '',
      loadedFiles: loaded.length,
      loadedIds: loaded.map(f => String(db.ms[f].id)),
      bound: recs.filter(q => q._viewBound === 1).length,
      cachedText: recs.filter(q => typeof q._searchText === 'string').length,
      pageMeta: (document.getElementById('pageMeta') || {}).textContent || ''
    };
  });

  // ---------- A 首屏：只加载当前页涉及文件 ----------
  const A = await snap();
  check('A1 面试分区记录数=1292、首屏 20 张题卡正常渲染', A.recs === TOTAL && A.cards === 20 && A.firstCard.trim().length > 0, JSON.stringify(A));
  check('A2 不再全量加载正文：已加载文件数 < 4（仅当前页涉及文件）', A.loadedFiles >= 1 && A.loadedFiles < FILES.length, JSON.stringify({ loaded: A.loadedFiles, ids: A.loadedIds }));
  check('A3 仅当前页 20 条记录挂载正文（_viewBound===20）', A.bound === 20, String(A.bound));

  // ---------- B 翻页：同文件内旧页记录卸载；跨文件释放旧正文 ----------
  await p.evaluate(() => goPage(2)); await sleep(900);
  const B1 = await snap();
  check('B1 翻到第 2 页后仅本页 20 条记录挂载（旧的已卸载）', B1.cards === 20 && B1.bound <= 20, JSON.stringify({ bound: B1.bound, cards: B1.cards }));
  check('B2 第 2 页仍只加载当前页涉及文件，正文未累积', B1.loadedFiles >= 1 && B1.loadedFiles < FILES.length, JSON.stringify({ loaded: B1.loadedFiles, ids: B1.loadedIds }));
  const totalPages = await p.evaluate(() => Math.ceil(filteredQuestions.length / PAGE_SIZE));
  await p.evaluate(n => goPage(n), totalPages); await sleep(1500);
  const B2 = await snap();
  check('B3 跳到末页后旧文件正文已释放：已加载文件数仍 < 4 且记录挂载 <=20', B2.loadedFiles >= 1 && B2.loadedFiles < FILES.length && B2.bound <= 20 && B2.shown === TOTAL, JSON.stringify({ loaded: B2.loadedFiles, ids: B2.loadedIds, bound: B2.bound, shown: B2.shown }));

  // 回到第 1 页
  await p.evaluate(() => goPage(1)); await sleep(1000);
  const beforeSearch = await p.evaluate(() => document.getElementById('content').textContent);
  check('B4 搜索前当前页不含待搜索关键词（确保命中来自非当前页）', !beforeSearch.includes(KW_CONTENT) && !beforeSearch.includes(KW_ANALYSIS));

  // ---------- C 全文搜索：流式扫描命中非当前页题干 / 解析 ----------
  const doSearch = async (kw) => {
    await p.evaluate(k => { const sb = document.getElementById('searchBox'); sb.value = k; sb.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('searchBtn').click(); }, kw);
    for (let t = 0; t < 100; t++) {
      await sleep(200);
      const r = await p.evaluate(() => ({
        shown: filteredQuestions.length,
        cards: document.querySelectorAll('#content article.mian-shi-question').length,
        txt: document.getElementById('content').textContent
      }));
      if (r.cards >= 1 && r.txt.includes(kw)) return r;
      if (r.cards === 0 && t > 30) return r;
    }
    return p.evaluate(() => ({ shown: filteredQuestions.length, cards: document.querySelectorAll('#content article.mian-shi-question').length, txt: document.getElementById('content').textContent }));
  };
  const C1 = await doSearch(KW_CONTENT);
  check('C1 面试全文搜索命中非当前页题干（仅 1 题且题卡渲染出该题干）', C1.shown === 1 && C1.cards === 1 && C1.txt.includes(KW_CONTENT), JSON.stringify({ shown: C1.shown, cards: C1.cards }));
  const C1s = await snap();
  check('C2 搜索后不把全文 _searchText 缓存到视图记录，且扫描临时加载的正文已释放（已加载文件 < 4）', C1s.cachedText === 0 && C1s.loadedFiles < FILES.length, JSON.stringify({ cachedText: C1s.cachedText, loadedFiles: C1s.loadedFiles }));
  const C3 = await doSearch(KW_ANALYSIS);
  check('C3 面试全文搜索命中示范答题解析（仅 1 题且卡片内含该解析文本）', C3.shown === 1 && C3.cards === 1 && C3.txt.includes(KW_ANALYSIS), JSON.stringify({ shown: C3.shown, cards: C3.cards }));

  // ---------- D 清空搜索恢复 ----------
  await p.evaluate(() => { const sb = document.getElementById('searchBox'); sb.value = ''; sb.dispatchEvent(new Event('input', { bubbles: true })); });
  for (let t = 0; t < 80; t++) { await sleep(200); const n = await p.evaluate(() => filteredQuestions.length); if (n === TOTAL) break; }
  const D = await snap();
  check('D1 清空搜索恢复全部 1292 题、首屏 20 卡、仅本页记录挂载', D.shown === TOTAL && D.cards === 20 && D.bound === 20, JSON.stringify({ shown: D.shown, cards: D.cards, bound: D.bound }));
  check('D2 搜索结果清理后已加载正文仍为按需（<4 文件）', D.loadedFiles < FILES.length, String(D.loadedFiles));

  // ---------- E 既有面试题型筛选在轻量记录上仍正确 ----------
  const typeCheck = await p.evaluate(() => {
    const recs = getZoneQuestions('ms', '__all__');
    const counts = {}; recs.forEach(q => { const t = getSpecialQuestionType(q); counts[t] = (counts[t] || 0) + 1; });
    const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    filterState.module = top; renderQuestions();
    return { top, expected: counts[top] };
  });
  await sleep(1000);
  const E = await p.evaluate(() => ({ shown: filteredQuestions.length, cards: document.querySelectorAll('#content article.mian-shi-question').length, types: filteredQuestions.map(q => getSpecialQuestionType(q)) }));
  check('E1 面试题型筛选（轻量记录）题数与卡片一致', E.shown === typeCheck.expected && E.cards === Math.min(20, E.shown) && E.types.every(t => t === typeCheck.top), JSON.stringify({ E, typeCheck }));

  check('F 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n共 ${pass + fail} 项：通过 ${pass}，失败 ${fail}`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
