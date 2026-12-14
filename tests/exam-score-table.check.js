// 回归：智能组卷分值表（用户口径②：重排分值表，使「全对 = 声明满分」）
// [EXAM-SCORE 2026-12-14] 旧表卷面合计 gk 97.50 / lk 96.00 / sy 151.20（sy 全对超满分）。
// 本测试断言：三套卷的模块满分合计严格等于 EXAM_CONFIG.fullScore，且国考全对实得 = 100.00。
const { chromium } = require('playwright');
const path = require('path');

const CONF = {
  gk: [['政治理论', '政治理论', 80], ['常识判断', '常识判断', 80], ['言语理解', '逻辑填空', 80], ['数量关系', '数量关系', 80], ['判断推理', '图形推理', 40], ['判断推理', '定义判断', 40], ['判断推理', '类比推理', 40], ['判断推理', '逻辑判断', 40], ['资料分析', '综合资料', 80]],
  lk: [['政治理论', '政治理论', 80], ['常识判断', '常识判断', 80], ['言语理解', '逻辑填空', 80], ['数量关系', '数量关系', 80], ['判断推理', '图形推理', 80], ['资料分析', '综合资料', 80]],
  sy: [['常识判断', '常识判断', 80], ['言语理解', '逻辑填空', 80], ['数量关系', '数量关系', 80], ['判断推理', '图形推理', 40], ['判断推理', '定义判断', 40], ['判断推理', '类比推理', 40], ['判断推理', '逻辑判断', 40], ['判断推理', '综合判断推理', 20], ['资料分析', '综合资料', 80]]
};

async function runMode(browser, mode, withAllCorrect) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto('file://' + path.resolve('index.html'), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => typeof window.examStart === 'function', { timeout: 60_000 });
  const out = await page.evaluate(async ({ mode, conf, withAllCorrect }) => {
    const mkq = (i, big, sub) => ({ content: big + '#' + (i + 1), options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }], correctAnswer: 'A', bigCategory: big, subType: sub, leafCategory: sub });
    const qs = [];
    conf.forEach(([big, sub, n]) => { for (let i = 0; i < n; i++) qs.push(mkq(i, big, sub)); });
    ['gk', 'mk', 'sy'].forEach(z => { db[z] = { f_test: { id: 'f_test', fileName: '受控题库.测试', questions: qs.map(q => Object.assign({}, q)) } }; index[z] = []; });
    try { localStorage.removeItem('exam_progress_' + mode); } catch (e) {}
    try { localStorage.removeItem('exam_history_' + mode); } catch (e) {}
    try { openToolFullscreen(mode === 'gk' ? 'exam-gk' : mode === 'sy' ? 'exam-sy' : 'exam-lk'); } catch (e) {}
    await window.examStart(mode);
    const prog = JSON.parse(localStorage.getItem('exam_progress_' + mode) || 'null');
    if (!prog) return { error: 'no progress' };
    const n = prog.questions.length;
    if (withAllCorrect) {
      for (let i = 0; i < n; i++) {
        window.examGoTo(i);
        const key = prog.questions[i]._key;
        window.examSelectOption(key, 'A');
      }
    }
    window.examSubmitPaper(true);
    const txt = (document.getElementById('examApp') || document.body).innerText;
    const m = txt.match(/([\d.]+)\s*\/\s*(\d+(?:\.\d+)?)\s*分/);
    const table = document.querySelectorAll('#examApp table.exam-detail')[0];
    const rows = table ? Array.from(table.querySelectorAll('tbody tr')).map(tr => Array.from(tr.children).map(td => td.innerText.trim())) : [];
    const fullSum = rows.reduce((a, r) => a + (parseFloat(r[2]) || 0), 0);
    return {
      questions: n,
      declared: m ? Number(m[2]) : null,
      actualFull: Math.round(fullSum * 100) / 100,
      scored: m ? Number(m[1]) : null,
      rows: rows.map(r => r[0] + ' ' + r[2])
    };
  }, { mode, conf: CONF[mode], withAllCorrect });
  out.errors = errors.filter(e => !/ResizeObserver|favicon/.test(e));
  await page.close();
  return out;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const gk = await runMode(browser, 'gk', true);
  const lk = await runMode(browser, 'lk', false);
  const sy = await runMode(browser, 'sy', false);
  await browser.close();

  const check = (n, ok, extra) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok || !extra ? '' : ' → ' + extra)); if (!ok) process.exitCode = 1; };
  check('S1 国考卷面满分合计 = 100.00', gk.actualFull === 100 && gk.declared === 100, JSON.stringify(gk));
  check('S2 国考全对实得 = 100.00', gk.scored === 100, '实得 ' + gk.scored);
  check('S3 联考卷面满分合计 = 100.00', lk.actualFull === 100 && lk.declared === 100, JSON.stringify(lk));
  check('S4 事业单位卷面满分合计 = 150.00', sy.actualFull === 150 && sy.declared === 150, JSON.stringify(sy));
  check('S5 国考模块满分 12/7.5/24/8.5/28/20', JSON.stringify(gk.rows) === JSON.stringify(['政治理论 12.00', '常识判断 7.50', '言语理解 24.00', '数量关系 8.50', '判断推理 28.00', '资料分析 20.00']), JSON.stringify(gk.rows));
  const errs = [].concat(gk.errors || [], lk.errors || [], sy.errors || []);
  check('S6 三套卷无 JS 报错', errs.length === 0, errs.slice(0, 3).join('; '));
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
