// 回归：轻量视图记录的判分口径（JUDGE-FIX 2026-12-14）
// 背景：视图记录（_view=1）不携带 options 数组 ⇒ getOptions(记录) 恒为空，
//   旧代码会把每一道选项题都送进「判断题」分支（correctAnswer='A' 被 /^A$/ 认成「对」），
//   答对也判 false —— 分区正确率被系统性低估。
// 守三件事：
//   ① 选项题记录按 _qzCorrectRaw 比字母（答对判 true）
//   ② 判断题记录按 _qzJudge 比较（对/错），2 对 1 错 = 66.7%
//   ③ 顶部分区正确率与逐题判分同口径
// 注：模块条按钮上的「每模块正确率」已在 2026-12-15 移到侧边栏「📊 做题统计」，
//   那条链路的回归见 tests/sidebar-done-accuracy.check.js。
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
    const out = {};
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
    try { renderZoneStats(); } catch (e) {}
    out.acc = (document.getElementById('zoneAccuracy') || {}).textContent || '';
    out.sample = (function () {
      const arr = getZoneQuestions('gk', '__all__');
      const rec = arr.find(q => q._answered !== undefined && q._qzJudge === undefined);
      return rec ? { view: rec._view, judge: rec._qzJudge, raw: rec._qzCorrectRaw, answered: rec._answered, ok: isAnsweredCorrect(rec) } : null;
    })();

    // —— 判断题（无选项，按 _qzJudge 路由）：2 对 1 错 ——
    const mkJudge = i => ({ content: '判断题' + i, correctAnswer: { choice: '0', type: 201 }, bigCategory: '判断推理', subType: '判断推理', leafCategory: '判断推理', solution: '<p>故本题说法正确。</p>' });
    const jqs = []; for (let i = 0; i < 4; i++) jqs.push(mkJudge(i));
    db.gk = { f_judge: { id: 'f_judge', fileName: '判断题.题库', questions: jqs, answered: { 'ff_judge_q0': '对', 'ff_judge_q1': '对', 'ff_judge_q2': '错' } } };
    index.gk = []; _prepFiles.gk = {};
    try { dropSnapshot(); } catch (e) {}
    _snap.arr = null; _snap.zone = null; _snap.epoch = -1; _snap.fileCount = -1;
    _gfbMemo.sig = null; _gfbMemo.arr = null; _gfcMemo.sig = null; _gfcMemo.arr = null;
    try { renderZoneStats(); } catch (e) {}
    out.judgeAcc = (document.getElementById('zoneAccuracy') || {}).textContent || '';
    out.judgeSample = (function () {
      const arr = getZoneQuestions('gk', '__all__');
      const rec = arr.find(q => q._answered !== undefined);
      return rec ? { view: rec._view, judge: rec._qzJudge, answered: rec._answered, ok: isAnsweredCorrect(rec) } : null;
    })();
    return out;
  });

  const check = (n, ok, extra) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok || !extra ? '' : ' → ' + extra)); if (!ok) process.exitCode = 1; };

  check('J1 选项题记录按 _qzCorrectRaw 比字母：答对判 true',
    r.sample && r.sample.view === 1 && r.sample.ok === true, JSON.stringify(r.sample));
  check('J2 顶部分区正确率同口径 78.6%', /78\.6%/.test(r.acc), r.acc);
  check('J3 判断题记录按 _qzJudge：2 对 1 错 = 66.7%',
    /66\.7%/.test(r.judgeAcc) && r.judgeSample && r.judgeSample.judge === '对' && r.judgeSample.ok === true,
    r.judgeAcc + ' / ' + JSON.stringify(r.judgeSample));
  const jsErrs = errors.filter(e => !/ResizeObserver|favicon/.test(e));
  check('J4 无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 3).join('; '));

  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
