// 回归：智能组卷（按模块/分类组卷）抽题口径
// [EXAM-POOL 2026-12-14] 守住三条：
//   ① 交卷写入的 exam_history_* 必须真的被用上（连续两次组卷不能是同一套题）
//   ② 「判断推理」模块不能抽到其它模块的题（旧判据「有 subType 就算判断推理」曾让联考 30/30 全是言语题）
//   ③ 每个模块的实际题数/卷内不重复（模块配比不能被抽取逻辑吃掉）
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  const errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await page.goto('file://' + path.resolve('index.html'), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => typeof window.examStart === 'function', { timeout: 60_000 });

  const r = await page.evaluate(async () => {
    const out = {};
    const mkq = (i, big, sub) => ({
      content: big + '第' + (i + 1) + '题（' + sub + '）',
      options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }],
      correctAnswer: 'A', bigCategory: big, subType: sub, leafCategory: sub
    });
    const seed = [
      ['政治理论', '政治理论', 60], ['常识判断', '常识判断', 60],
      ['言语理解', '逻辑填空', 60], ['数量关系', '数量关系', 60],
      ['判断推理', '图形推理', 20], ['判断推理', '定义判断', 20],
      ['判断推理', '类比推理', 20], ['判断推理', '逻辑判断', 20],
      ['资料分析', '综合资料', 60]
    ];
    const qs = [];
    seed.forEach(([big, sub, n]) => { for (let i = 0; i < n; i++) qs.push(mkq(i, big, sub)); });
    // 无分类题：检验空 subType 不会污染子类池
    for (let i = 0; i < 10; i++) { const q = mkq(i, '判断推理', ''); delete q.subType; delete q.leafCategory; qs.push(q); }

    // 组卷结束会 releaseZoneBodies；每轮开考前重新铺同样题库，保证两轮条件对称
    const seedDb = (zones) => { zones.forEach(z => { db[z] = { f_test: { fileName: '受控题库.测试', questions: qs.map(q => Object.assign({}, q)) } }; index[z] = []; }); };
    const readQ = (mode) => { try { const p = JSON.parse(localStorage.getItem('exam_progress_' + mode) || 'null'); return p && p.questions || null; } catch (e) { return null; } };
    const stat = arr => {
      const by = {};
      arr.forEach(q => { by[q._examModule] = (by[q._examModule] || 0) + 1; });
      return {
        count: arr.length, by,
        foreign: arr.filter(q => q.bigCategory && q.bigCategory !== q._examModule).map(q => q._examModule + '←' + q.bigCategory + '/' + (q.subType || '∅') + ':' + q.content),
        dup: arr.length - new Set(arr.map(q => q._key)).size,
        keys: arr.map(q => q._key)
      };
    };

    try { localStorage.removeItem('exam_history_gk'); localStorage.removeItem('exam_history_lk'); } catch (e) {}
    try { openToolFullscreen('exam-gk'); } catch (e) {}

    // —— 国考：连考两轮 ——
    seedDb(['gk', 'mk', 'sy']);
    await window.examStart('gk');
    const a1 = stat(readQ('gk'));
    window.examSubmitPaper(true);
    out.historyLen = (function () { try { return JSON.parse(localStorage.getItem('exam_history_gk') || '[]').length; } catch (e) { return -1; } })();

    seedDb(['gk', 'mk', 'sy']);
    await window.examStart('gk');
    const a2 = stat(readQ('gk'));
    out.gk1 = { count: a1.count, by: a1.by, foreign: a1.foreign.slice(0, 4), dup: a1.dup };
    out.gk2 = { count: a2.count, by: a2.by, foreign: a2.foreign.slice(0, 4), dup: a2.dup };
    out.overlap = a2.count ? a2.keys.filter(k => a1.keys.indexOf(k) >= 0).length : -1;
    out.sameOrder = a1.keys.join(',') === a2.keys.join(',');

    // —— 联考：判断推理不能被言语题占位（旧 bug 30/30） ——
    seedDb(['gk', 'mk', 'sy']);
    try { openToolFullscreen('exam-lk'); } catch (e) {}
    await window.examStart('lk');
    const b1 = stat(readQ('lk'));
    out.lk = { count: b1.count, by: b1.by, foreign: b1.foreign.slice(0, 4), dup: b1.dup };
    try { localStorage.removeItem('exam_progress_lk'); localStorage.removeItem('exam_history_lk'); } catch (e) {}
    return out;
  });

  const check = (n, ok, extra) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok || !extra ? '' : ' → ' + extra)); if (!ok) process.exitCode = 1; };
  const want = { '政治理论': 20, '常识判断': 15, '言语理解': 30, '数量关系': 10, '判断推理': 35, '资料分析': 20 };

  check('T1 首轮题数 = 130', r.gk1 && r.gk1.count === 130, r.gk1 && r.gk1.count);
  check('T2 首轮各模块题数与配置一致', r.gk1 && Object.keys(want).every(k => r.gk1.by[k] === want[k]), JSON.stringify(r.gk1 && r.gk1.by));
  check('T3 首轮无跨模块串题（判断推理不含其它模块）', r.gk1 && r.gk1.foreign.length === 0, r.gk1 && r.gk1.foreign.join(' | '));
  check('T4 首轮卷内无重复题', r.gk1 && r.gk1.dup === 0, r.gk1 && r.gk1.dup);
  check('T5 交卷后历史已写入 130 条', r.historyLen === 130, r.historyLen);
  check('T6 第二轮与首轮无重复（历史去重生效）', r.overlap === 0, '重叠 ' + r.overlap + ' 题');
  check('T7 第二轮顺序不固定（已打乱）', r.sameOrder === false);
  check('T8 第二轮题数与模块配比仍正确', r.gk2 && r.gk2.count === 130 && Object.keys(want).every(k => r.gk2.by[k] === want[k]), JSON.stringify(r.gk2 && r.gk2.by));
  check('T9 联考题数 = 120 且配比正确', r.lk && r.lk.count === 120 && r.lk.by['判断推理'] === 30 && r.lk.by['言语理解'] === 35, JSON.stringify(r.lk && r.lk.by));
  check('T10 联考判断推理不含其它模块题（旧 bug：30/30 全串）', r.lk && r.lk.foreign.length === 0, r.lk && r.lk.foreign.join(' | '));
  check('T11 联考卷内无重复题', r.lk && r.lk.dup === 0, r.lk && r.lk.dup);
  const jsErrs = errors.filter(e => !/ResizeObserver|favicon/.test(e));
  check('T12 无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 3).join('; '));

  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
