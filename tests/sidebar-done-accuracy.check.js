// 回归：侧边栏「做题统计」每模块正确率（行内显示，不换行）
// [UI 2026-12-15] 守这些事实：
//   ① 正确率在侧边栏「📊 做题统计」的每个模块行里，与题数同一行（不许换行成第二行）
//   ② 口径 = isAnsweredCorrect()：分母是「判得出对错的已做题」，申论/综应/空题位显示「—」而不是 0%
//   ③ 历史作答（正文不在内存的轻量壳）能被算出来，且**只读**：不加载正文入 db、不补写 state
//   ④ 正在做的题（正文在内存）作答 / 撤销后，数字当场跟着变
//   ⑤ 模块条（.module-btn）里不再重复出现正确率 —— 用户明确「位置在这里，不是那里」
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const html = fs.readFileSync(path.resolve('index.html'), 'utf8');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto('file://' + path.resolve('index.html'), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => typeof window.refreshSidebarDoneStats === 'function', { timeout: 60_000 });

  const r = await page.evaluate(async () => {
    const out = {};
    const opt = (a) => [{ text: a }, { text: 'B' }, { text: 'C' }, { text: 'D' }];
    const mc = (big, correct, i) => ({ content: big + '题' + i, options: opt('A'), correctAnswer: correct, bigCategory: big, subType: big, leafCategory: big });
    const judge = (choice, i) => ({ content: '判断题' + i, correctAnswer: { choice: choice, type: 201 }, bigCategory: '判断推理', subType: '判断推理', leafCategory: '判断推理', solution: '<p>故本题说法正确。</p>' });

    // ── 清场：所有分区清空，避免真实题库干扰 ──
    ZONE_IDS.forEach(z => { db[z] = {}; index[z] = []; });
    _prepFiles.gk = {};
    _doneStatsCache = null; _doneStatsStamp = 0;
    _accFlags = {}; _accMiss = {};

    /* ── 文件 1：轻量壳（正文只在 IndexedDB）—— 模拟「历史作答」 ──
       政治理论：A 对 / A 错 / C 对 ⇒ 2 对 1 错 = 66.7%
       判断推理：判断题（标准答案「对」）答「对」⇒ 1/1 = 100% */
    const q1 = [
      mc('政治理论', 'A', 0), mc('政治理论', 'B', 1), mc('政治理论', 'C', 2),
      judge('0', 3)
    ];
    await idbSet('file:gk:hist1', { id: 'hist1', zone: 'gk', fileName: '历史卷.题库', questions: q1 });
    await idbMetaSet(metaKey('gk', 'hist1'), { items: [
      { k: 'fhist1_q0', m: '政治理论' }, { k: 'fhist1_q1', m: '政治理论' },
      { k: 'fhist1_q2', m: '政治理论' }, { k: 'fhist1_q3', m: '判断推理' }
    ] });
    db.gk.hist1 = { id: 'hist1', zone: 'gk', [BODY_SHELL_MARK]: true, answered: {
      fhist1_q0: 'A', fhist1_q1: 'A', fhist1_q2: 'C', fhist1_q3: '对'
    } };

    /* ── 文件 2：题位是空位（重复题迁移留下的 null）—— 判不出对错 ──
       资料分析：2 题都有作答值，但没有题体 ⇒ 题数照算、正确率必须「—」 */
    await idbSet('file:gk:hist2', { id: 'hist2', zone: 'gk', fileName: '空位卷.题库', questions: [null, null] });
    await idbMetaSet(metaKey('gk', 'hist2'), { items: [
      { k: 'fhist2_q0', m: '资料分析' }, { k: 'fhist2_q1', m: '资料分析' }
    ] });
    db.gk.hist2 = { id: 'hist2', zone: 'gk', [BODY_SHELL_MARK]: true, answered: { fhist2_q0: 'A', fhist2_q1: 'A' } };

    /* ── 文件 3：正文在内存（正在做的那一份），标题下先不出现 ── */
    const q3 = [mc('数量关系', 'A', 0), mc('数量关系', 'A', 1)];
    db.gk.live1 = { id: 'live1', zone: 'gk', fileName: '内存卷.题库', questions: q3, answered: {} };

    index.gk = [
      { id: 'hist1', fileName: '历史卷.题库', module: '政治理论', count: q1.length },
      { id: 'hist2', fileName: '空位卷.题库', module: '资料分析', count: 2 },
      { id: 'live1', fileName: '内存卷.题库', module: '数量关系', count: q3.length }
    ];

    /* 抽屉必须有真实宽度，否则「右边缘在行内 / 无横向溢出」是空洞断言（0<=0.5 恒真）。
       移动端 init 之后 300ms 会跑一次 forceFixSidebar()（把宽度压回 0、isSidebarOpen=false），
       所以必须等它跑完再 openSidebar()，否则抽屉会被那一次重置关掉。 */
    await new Promise(r => setTimeout(r, 900));
    try { openSidebar(); } catch (e) {}
    await new Promise(r => setTimeout(r, 600));     // 宽度有 0.35s 过渡：过早测量量到的是展开中途的窄宽
    out.drawerW = Math.round((document.getElementById('sidebar') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width);
    out.rowsW = Math.round((document.getElementById('sidebarDoneRows') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width);
    await refreshSidebarDoneStats();

    const readRows = () => Array.from(document.querySelectorAll('#sidebarDoneRows .sd-row')).map(el => {
      const num = el.querySelector('.sd-num'), rate = el.querySelector('.sd-rate');
      const rb = el.getBoundingClientRect(), nb = num.getBoundingClientRect(), tb = rate.getBoundingClientRect();
      return {
        name: (el.querySelector('.sd-name') || {}).textContent || '',
        count: (num || {}).textContent || '',
        rate: (rate || {}).textContent || '',
        rateCls: (rate || {}).className || '',
        rowH: Math.round(rb.height * 10) / 10,
        sameLine: Math.abs(nb.top - tb.top) <= 2,
        insideRow: tb.right <= rb.right + 0.5,
        noOverflowX: el.scrollWidth <= el.clientWidth + 1,
        title: el.getAttribute('title') || ''
      };
    });
    const mapRows = rows => { const m = {}; rows.forEach(x => { m[x.name] = x; }); return m; };

    out.shellStillShell = db.gk.hist1[BODY_SHELL_MARK] === true && !Array.isArray(db.gk.hist1.questions);
    out.stateNotWritten = (await idbGet(ansStateKey('gk', 'hist1'))) === null;
    out.totalText = (document.getElementById('sidebarDoneTotal') || {}).textContent || '';
    out.rows1 = readRows();
    out.by1 = mapRows(out.rows1);

    // ── 作答即时记录：答对 1 题 ──
    const stampBefore = _doneStatsStamp;
    await saveQuestionState('gk', 'live1', 'flive1_q0', 'A');
    out.stampBumped = _doneStatsStamp > stampBefore;
    await refreshSidebarDoneStats();
    out.by2 = mapRows(readRows());

    // ── 再答错 1 题：1 对 1 错 = 50.0% ──
    await saveQuestionState('gk', 'live1', 'flive1_q1', 'B');
    await refreshSidebarDoneStats();
    out.by3 = mapRows(readRows());

    // ── 撤销作答：回到 1 对 0 错 = 100.0% ──
    await removeQuestionState('gk', 'live1', 'flive1_q1');
    await refreshSidebarDoneStats();
    out.by4 = mapRows(readRows());

    return out;
  });

  // —— 手机宽度（85vw 抽屉）再量一次：正确率同样不许换行、不许溢出 ——
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    await new Promise(r => setTimeout(r, 500));   // 视口变化后 forceFixSidebar 还会再压一次宽度
    try { openSidebar(); } catch (e) {}
    await new Promise(r => setTimeout(r, 600));
    await refreshSidebarDoneStats();
  });
  await page.waitForTimeout(150);
  const mob = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#sidebarDoneRows .sd-row')).map(el => {
      const rb = el.getBoundingClientRect();
      const tb = el.querySelector('.sd-rate').getBoundingClientRect();
      const nb = el.querySelector('.sd-num').getBoundingClientRect();
      return {
        name: (el.querySelector('.sd-name') || {}).textContent || '',
        rate: (el.querySelector('.sd-rate') || {}).textContent || '',
        rowH: Math.round(rb.height * 10) / 10,
        sameLine: Math.abs(nb.top - tb.top) <= 2,
        insideRow: tb.right <= rb.right + 0.5,
        noOverflowX: el.scrollWidth <= el.clientWidth + 1
      };
    });
    return { rows, sidebarW: Math.round(document.getElementById('sidebar').getBoundingClientRect().width), vw: window.innerWidth };
  });

  const check = (n, ok, extra) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok || !extra ? '' : ' → ' + extra)); if (!ok) process.exitCode = 1; };

  // —— 静态：位置与样式 ——
  check('S1 每行四列且中间列可压缩（minmax(0,1fr)，不会把正确率顶到下一行）',
    /\.sd-row\s*\{[^}]*grid-template-columns:62px minmax\(0,1fr\) 50px 40px/.test(html));
  check('S2 正确率单元 white-space:nowrap（不换行）',
    /\.sd-rate\s*\{[^}]*white-space:nowrap/.test(html));
  check('S3 模块条里不再有正确率（位置只在侧边栏）',
    html.indexOf('.module-btn .rate') === -1 && html.indexOf('data-module="all">📂 全部<span class="count">\' + counts.all + \' 题</span></button>\'') > 0);
  check('S4 判分走唯一入口 isAnsweredCorrect（不自写字母比较）',
    /function accCorrectOfFile[\s\S]{0,900}?isAnsweredCorrect\(q\)/.test(html));

  // —— 动态：口径 ——
  const b1 = r.by1 || {};
  check('A1 历史作答（轻量壳）算出正确率：政治理论 3 题 66.7%',
    b1['政治理论'] && b1['政治理论'].count === '3' && b1['政治理论'].rate === '66.7%' && b1['政治理论'].rateCls.indexOf('mid') > 0,
    JSON.stringify(b1['政治理论']));
  check('A2 判断题走 extractJudgeCorrect：答「对」= 100.0%',
    b1['判断推理'] && b1['判断推理'].rate === '100.0%' && b1['判断推理'].rateCls.indexOf('hi') > 0,
    JSON.stringify(b1['判断推理']));
  check('A3 空题位只算题数、正确率「—」（不写 0.0%）',
    b1['资料分析'] && b1['资料分析'].count === '2' && b1['资料分析'].rate === '—' && b1['资料分析'].rateCls.indexOf('na') > 0,
    JSON.stringify(b1['资料分析']));
  check('A4 未做过的模块不出现在列表', !b1['数量关系'], JSON.stringify(Object.keys(b1)));
  check('A5 顶部题数合计 = 各模块题数之和（3+1+2）', r.totalText.indexOf('已做 6 题') > 0, r.totalText);
  check('A6 title 里带正确题数与正确率（长按/悬停可核对）',
    /政治理论：3 题 · 正确 2 题 \/ 正确率 66\.7%/.test(b1['政治理论'].title), b1['政治理论'].title);

  // —— 动态：只读保证 ——
  check('R1 扫描不把正文加载进 db（仍是轻量壳）', r.shellStillShell === true, String(r.shellStillShell));
  check('R2 扫描不补写 state（ansState 读回 null）', r.stateNotWritten === true, String(r.stateNotWritten));

  // —— 动态：不换行 ——
  const rows = r.rows1 || [];
  check('L0 抽屉与行容器有真实宽度（否则下面的溢断断言是空洞的）', r.drawerW > 300 && r.rowsW > 200,
    'drawer=' + r.drawerW + ' rows=' + r.rowsW);
  check('L1 三行都在同一行内（题数 / 正确率顶边对齐，行高 ≤18px）',
    rows.length === 3 && rows.every(x => x.sameLine && x.rowH <= 18),
    JSON.stringify(rows.map(x => ({ n: x.name, h: x.rowH, same: x.sameLine }))));
  check('L2 正确率不溢出所在行（右边缘在行内、无横向滚动）',
    rows.length === 3 && rows.every(x => x.insideRow && x.noOverflowX),
    JSON.stringify(rows.map(x => ({ n: x.name, in: x.insideRow, noX: x.noOverflowX }))));

  // —— 动态：作答 / 撤销即时生效 ——
  const b2 = r.by2 || {}, b3 = r.by3 || {}, b4 = r.by4 || {};
  check('D1 作答落盘同时记下对错（内存文件）⇒ 数量关系 1 题 100.0%',
    r.stampBumped === true && b2['数量关系'] && b2['数量关系'].count === '1' && b2['数量关系'].rate === '100.0%',
    JSON.stringify(b2['数量关系']) + ' stamp=' + r.stampBumped);
  check('D2 再答错一题 ⇒ 2 题 50.0%',
    b3['数量关系'] && b3['数量关系'].count === '2' && b3['数量关系'].rate === '50.0%',
    JSON.stringify(b3['数量关系']));
  check('D3 撤销作答 ⇒ 回到 1 题 100.0%（统计同步作废）',
    b4['数量关系'] && b4['数量关系'].count === '1' && b4['数量关系'].rate === '100.0%',
    JSON.stringify(b4['数量关系']));

  const mrows = (mob.rows || []);
  check('MB0 手机抽屉有真实宽度（200 < 宽 ≤ 360）', mob.sidebarW > 200 && mob.sidebarW <= 360, 'w=' + mob.sidebarW + ' vw=' + mob.vw);
  check('MB1 手机 85vw 抽屉（宽 ≤360）里正确率仍与题数同行', mrows.length >= 3 && mrows.every(x => x.sameLine && x.rowH <= 18) && mob.sidebarW <= 360,
    JSON.stringify({ w: mob.sidebarW, rows: mrows.map(x => ({ n: x.name, h: x.rowH, s: x.sameLine })) }));
  check('MB2 手机宽度下正确率不溢出、无横向滚动', mrows.length >= 3 && mrows.every(x => x.insideRow && x.noOverflowX),
    JSON.stringify(mrows.map(x => ({ n: x.name, in: x.insideRow, noX: x.noOverflowX, r: x.rate }))));

  const jsErrs = errors.filter(e => !/ResizeObserver|favicon/.test(e));
  check('E1 无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 3).join('; '));

  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
