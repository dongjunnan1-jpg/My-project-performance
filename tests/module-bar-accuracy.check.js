// 回归：模块条「每个模块的正确率」+ 视图记录判分口径
// [UI 2026-12-14] 守三件事：
//   ① 每个模块按钮在题数下方显示该模块正确率（正确数/已做数），未做过显示「—」而不是 0%
//   ② 判分走视图记录标量（_qzCorrectRaw/_qzJudge），不再因为记录无 options 把选项题误判成判断题
//   ③ 模块正确率与顶部分区统计同口径（加权后与 #zoneAccuracy 一致）
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto('file://' + path.resolve('index.html'), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => typeof renderModuleBar === 'function', { timeout: 60_000 });

  const r = await page.evaluate(async () => {
    const mk = (big, sub, i) => ({ content: big + '题' + i, options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }], correctAnswer: 'A', bigCategory: big, subType: sub, leafCategory: sub });
    const spec = [
      ['常识判断', '常识判断', 40, { 0: 'A', 1: 'A', 2: 'A', 3: 'A', 4: 'B' }],
      ['政治理论', '政治理论', 20, {}],
      ['言语理解与表达', '逻辑填空', 60, { 0: 'A', 1: 'A', 2: 'A', 3: 'B' }],
      ['数量关系', '数量关系', 10, {}],
      ['判断推理', '图形推理', 35, { 0: 'A', 1: 'A', 2: 'B' }],
      ['资料分析', '综合资料', 20, { 0: 'A', 1: 'A' }]
    ];
    const qs = [];
    spec.forEach(([big, sub, n]) => { for (let i = 0; i < n; i++) qs.push(mk(big, sub, i)); });
    const answered = {};
    let base = 0;
    spec.forEach(([big, sub, n, ans]) => { Object.keys(ans).forEach(i => { answered['ff_test_q' + (base + Number(i))] = ans[i]; }); base += n; });
    db.gk = { f_test: { id: 'f_test', fileName: '受控.题库', questions: qs, answered } };
    index.gk = [];
    _prepFiles.gk = {};
    try { dropSnapshot(); } catch (e) {}
    _snap.arr = null; _snap.zone = null; _snap.epoch = -1; _snap.fileCount = -1;
    _gfbMemo.sig = null; _gfbMemo.arr = null; _gfcMemo.sig = null; _gfcMemo.arr = null;
    activeZone = 'gk';
    renderModuleBar();
    try { renderZoneStats(); } catch (e) {}

    const rows = Array.from(document.querySelectorAll('.module-btn')).map(b => ({
      name: ((b.childNodes[0] && b.childNodes[0].textContent) || '').trim(),
      count: (b.querySelector('.count') || {}).textContent || '',
      rate: (b.querySelector('.rate') || {}).textContent || ''
    }));
    const by = {};
    rows.forEach(x => { by[x.name.replace(/^📂\s*/, '')] = x.rate; });
    const acc = (document.getElementById('zoneAccuracy') || {}).textContent || '';
    // —— 判断题（无选项，_qzJudge 路由）单独验一轮：2 对 1 错 ——
    const mkJudge = i => ({ content: '判断题' + i, correctAnswer: { choice: '0', type: 201 }, bigCategory: '判断推理', subType: '判断推理', leafCategory: '判断推理', solution: '<p>故本题说法正确。</p>' });
    const jqs = []; for (let i = 0; i < 4; i++) jqs.push(mkJudge(i));
    db.gk = { f_judge: { id: 'f_judge', fileName: '判断题.题库', questions: jqs, answered: { 'ff_judge_q0': '对', 'ff_judge_q1': '对', 'ff_judge_q2': '错' } } };
    index.gk = []; _prepFiles.gk = {};
    try { dropSnapshot(); } catch (e) {}
    _snap.arr = null; _snap.zone = null; _snap.epoch = -1; _snap.fileCount = -1;
    _gfbMemo.sig = null; _gfbMemo.arr = null; _gfcMemo.sig = null; _gfcMemo.arr = null;
    renderModuleBar();
    try { renderZoneStats(); } catch (e) {}
    const judgeRate = (document.querySelector('.module-btn[data-module="判断推理"] .rate') || {}).textContent || '';
    const judgeAcc = (document.getElementById('zoneAccuracy') || {}).textContent || '';
    return {
      rows, by, acc, judgeRate, judgeAcc,
      sample: (function () {
        const arr = getZoneQuestions('gk', '__all__');
        const rec = arr.find(q => q._answered !== undefined);
        return rec ? { view: rec._view, judge: rec._qzJudge, raw: rec._qzCorrectRaw, answered: rec._answered, ok: isAnsweredCorrect(rec) } : null;
      })()
    };
  });

  const check = (n, ok, extra) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok || !extra ? '' : ' → ' + extra)); if (!ok) process.exitCode = 1; };
  const b = r.by;
  check('M1 全部显示整体正确率 78.6%', b['全部'] === '正确率 78.6%', b['全部']);
  check('M2 常识判断 80.0%（4/5）', b['常识判断'] === '正确率 80.0%', b['常识判断']);
  check('M3 言语理解与表达（键为原模块名）75.0%（3/4）', b['言语理解与表达'] === '正确率 75.0%', b['言语理解与表达']);
  check('M4 判断推理 66.7%（2/3）', b['判断推理'] === '正确率 66.7%', b['判断推理']);
  check('M5 资料分析 100.0%（2/2）', b['资料分析'] === '正确率 100.0%', b['资料分析']);
  check('M6 未做模块显示「正确率 —」（不是 0%）', b['政治理论'] === '正确率 —' && b['数量关系'] === '正确率 —', b['政治理论'] + ' / ' + b['数量关系']);
  check('M7 模块按钮共 7 个且都有 rate 行', r.rows.length === 7 && r.rows.every(x => /正确率/.test(x.rate)), JSON.stringify(r.rows.map(x => x.rate)));
  check('M8 顶部分区正确率与模块同口径 78.6%', /78\.6%/.test(r.acc), r.acc);
  check('M9 视图记录判分走标量（答对判 true）', r.sample && r.sample.view === 1 && r.sample.ok === true, JSON.stringify(r.sample));
  check('M11 判断题记录按 _qzJudge 判分：2 对 1 错 = 66.7%', r.judgeRate === '正确率 66.7%' && /66\.7%/.test(r.judgeAcc), r.judgeRate + ' / ' + r.judgeAcc);
  const jsErrs = errors.filter(e => !/ResizeObserver|favicon/.test(e));
  check('M10 无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 3).join('; '));

  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
