/*
 * 回归：题头「做过 N 次」隐藏 + 复制按钮并入正确率/评论组 —— 2026-12-07
 *
 * 用户诉求：
 *   ① 「做过几次」目前没有实用价值，先隐藏；
 *   ② 📋 复制按钮有用，放到「💬 评论数」旁边，视觉上更整体。
 *
 * 实现要点：
 *   - renderAttemptCounts() 由 SHOW_ATTEMPT_COUNT 开关控制渲染，默认 false：
 *     计数照旧写入 localStorage['qz_question_attempts_v1']（备份导出/导入要用），
 *     只是不再往题头插 .new-question-attempts 节点。
 *   - ensureQuestionCopyButton() 的插入位置从「标题行末尾」改为
 *     「.q-title-stats 内、.q-cmt 之后」；无评论徽章时落在组内末尾（难度徽章之后）。
 *
 * 断言：
 *   A. 390px 有评论：无「做过N次」；按钮父节点是统计组；紧跟在 💬 之后；与 💬 同行；24px 紧凑；
 *   B. 390px 无评论：按钮仍在组内，前一个兄弟是难度徽章；
 *   C. 360px：组内不拆行，按钮与 💬 同行；
 *   D. 390px + 19px 大字号：组内四项（正确率/难度/评论/复制）彼此同行
 *      （已知边界：整组会换到第二行，这是加按钮后 19px 的结构必然，不算拆行）；
 *   E. 桌面 1024px：按钮 26px（未被窄屏规则误伤）、仍在组内；
 *   F. 计数未丢：答题后 localStorage 仍写入，但页面不渲染节点；
 *   G. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/q-title-copy-position.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function buildFixture(tag, withComment) {
  const q = {
    id: 'off-cp-' + tag,
    content: '<p>规划作物种植时需要考虑当地自然条件。下列安排最合理的是：</p>',
    options: [
      '在黄土高原的塬面上大规模种植水稻，利用其平坦地形发展灌溉农业',
      '在长江中下游平原的圩田区种植油菜，充分利用冬季闲置农田',
      '在海南岛的山地丘陵开辟梯田种植甜菜，发挥其热带气候优势',
      '在塔里木盆地边缘大量栽培柑橘，依靠坎儿井解决灌溉水源问题'
    ],
    answer: 'B',
    analysis: '长江中下游平原圩田区冬季闲置，种植油菜可充分利用冬季农田。',
    correctRatio: 45,
    source: '2027年国家公务员录用考试《行测》题（行政执法卷网友回忆版）第29题'
  };
  if (withComment) { q.hasComment = true; q.cmtTotal = 4; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-pos-'));
  const file = path.join(dir, '行测_复制位置_' + tag + '.json');
  fs.writeFileSync(file, JSON.stringify({ questions: [q] }));
  return file;
}

/* 页面内：量按钮与组内各元素的中心线、父节点、相邻关系 */
const probe = () => {
  const t = document.querySelector('#content .question .q-title');
  if (!t) return { err: 'no .q-title' };
  const box = t.getBoundingClientRect();
  const cy = el => el ? Math.round(el.getBoundingClientRect().top - box.top + el.getBoundingClientRect().height / 2) : null;
  const stats = t.querySelector('.q-title-stats');
  const copy = t.querySelector('.q-copy-btn');
  const cmt = t.querySelector('.q-cmt');
  const diff = t.querySelector('.q-diff');
  const ratio = t.querySelector('.q-ratio');
  const prev = copy && copy.previousElementSibling;
  return {
    attemptsNodes: document.querySelectorAll('#content .new-question-attempts').length,
    hasStats: !!stats,
    hasCopy: !!copy,
    copyParentIsStats: !!(copy && stats && copy.parentElement === stats),
    copyPrevClass: prev ? String(prev.className || prev.tagName) : null,
    copyCy: cy(copy),
    cmtCy: cy(cmt),
    diffCy: cy(diff),
    ratioCy: cy(ratio),
    statsCy: cy(stats),
    copyW: copy ? Math.round(copy.getBoundingClientRect().width) : null,
    statsGap: stats ? getComputedStyle(stats).gap : null,
    copyMarginLeft: copy ? getComputedStyle(copy).marginLeft : null,
    copyOverflow: (copy && stats) ? Math.round(copy.getBoundingClientRect().right - box.right) : null
  };
};

async function loadCase(browser, { width, fsPx, tag, withComment = true, answer = false }) {
  const file = buildFixture(tag, withComment);
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);
  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1100);
  if (fsPx) await page.evaluate(v => document.documentElement.style.setProperty('--fs', v + 'px'), fsPx);
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const n = await page.evaluate(() => { try { return getZoneQuestions('gk', '__all__').length; } catch (e) { return 0; } });
    if (n >= 1) break;
  }
  await page.evaluate(() => switchZone('gk'));
  await sleep(1200);
  const info = await page.evaluate(probe);
  return { page, info, errs, answer };
}

const sameRow = (a, b, tol = 10) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const allErrs = [];

  /* ---------- A. 390px 有评论（用户报障场景） ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'a390' });
    allErrs.push(...errs);
    check('A0 390px：题头渲染出来', !info.err, JSON.stringify(info));
    check('A1 390px：题头不再渲染「做过 N 次」', info.attemptsNodes === 0, 'nodes=' + info.attemptsNodes);
    check('A2 390px：复制按钮的父节点是 .q-title-stats', info.copyParentIsStats, 'parent=' + (info.copyPrevClass || '') + ' copy=' + info.hasCopy);
    check('A3 390px：复制按钮紧跟在评论徽章之后', /q-cmt/.test(String(info.copyPrevClass)), String(info.copyPrevClass));
    check('A4 390px：复制按钮与评论徽章同一行', sameRow(info.copyCy, info.cmtCy, 6), 'copyCy=' + info.copyCy + ' cmtCy=' + info.cmtCy);
    check('A5 390px：复制按钮窄屏压到 24px', info.copyW === 24, 'w=' + info.copyW);
    check('A6 390px：组内间距由 flex gap 提供（按钮 margin-left 为 0）', info.copyMarginLeft === '0px', 'marginLeft=' + info.copyMarginLeft);
    check('A7 390px：复制按钮没有溢出标题行右边界', info.copyOverflow !== null && info.copyOverflow <= 1, 'overflow=' + info.copyOverflow + 'px');
    await page.close();
  }

  /* ---------- B. 390px 无评论：按钮落在组内末尾 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, tag: 'b390', withComment: false });
    allErrs.push(...errs);
    check('B1 390px 无评论：复制按钮仍在统计组内', info.copyParentIsStats, JSON.stringify(info));
    check('B2 390px 无评论：按钮前一个兄弟是难度徽章', /q-diff/.test(String(info.copyPrevClass)), String(info.copyPrevClass));
    check('B3 390px 无评论：按钮与难度徽章同一行', sameRow(info.copyCy, info.diffCy, 6), 'copyCy=' + info.copyCy + ' diffCy=' + info.diffCy);
    check('B4 390px 无评论：仍无「做过 N 次」', info.attemptsNodes === 0, 'nodes=' + info.attemptsNodes);
    await page.close();
  }

  /* ---------- C. 360px 窄屏 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 360, tag: 'c360' });
    allErrs.push(...errs);
    check('C1 360px：复制按钮与评论徽章同一行（组内不拆）', sameRow(info.copyCy, info.cmtCy, 6), 'copyCy=' + info.copyCy + ' cmtCy=' + info.cmtCy);
    check('C2 360px：组内四项同行（正确率/难度/评论/复制）',
      Math.max(info.ratioCy, info.diffCy, info.cmtCy, info.copyCy) - Math.min(info.ratioCy, info.diffCy, info.cmtCy, info.copyCy) <= 8,
      JSON.stringify({ r: info.ratioCy, d: info.diffCy, c: info.cmtCy, cp: info.copyCy }));
    check('C3 360px：无「做过 N 次」', info.attemptsNodes === 0, 'nodes=' + info.attemptsNodes);
    await page.close();
  }

  /* ---------- D. 390px + 19px 大字号 ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 390, fsPx: 19, tag: 'd390big' });
    allErrs.push(...errs);
    check('D1 390px/19px：组内四项仍彼此同行（允许整组换到第二行）',
      Math.max(info.ratioCy, info.diffCy, info.cmtCy, info.copyCy) - Math.min(info.ratioCy, info.diffCy, info.cmtCy, info.copyCy) <= 8,
      JSON.stringify({ r: info.ratioCy, d: info.diffCy, c: info.cmtCy, cp: info.copyCy }));
    check('D2 390px/19px：复制按钮仍在统计组内', info.copyParentIsStats, JSON.stringify(info));
    check('D3 390px/19px：无「做过 N 次」', info.attemptsNodes === 0, 'nodes=' + info.attemptsNodes);
    await page.close();
  }

  /* ---------- E. 桌面 1024px ---------- */
  {
    const { page, info, errs } = await loadCase(browser, { width: 1024, tag: 'e1024' });
    allErrs.push(...errs);
    check('E1 桌面：复制按钮在统计组内', info.copyParentIsStats, JSON.stringify(info));
    check('E2 桌面：按钮保持 26px（未被窄屏规则误伤）', info.copyW === 26, 'w=' + info.copyW);
    check('E3 桌面：复制按钮与评论徽章同一行', sameRow(info.copyCy, info.cmtCy, 6), 'copyCy=' + info.copyCy + ' cmtCy=' + info.cmtCy);
    check('E4 桌面：无「做过 N 次」', info.attemptsNodes === 0, 'nodes=' + info.attemptsNodes);
    await page.close();
  }

  /* ---------- F. 隐藏只是不渲染，计数照旧写入（备份依赖） ---------- */
  {
    const { page } = await loadCase(browser, { width: 390, tag: 'f390' });
    const key = await page.evaluate(() => filteredQuestions[0]._key);
    await page.evaluate(k => document.querySelector('#q-' + k + ' .option[data-letter="B"]').click(), key);
    await sleep(700);
    const st = await page.evaluate(k => {
      let store = {};
      try { store = JSON.parse(localStorage.getItem('qz_question_attempts_v1') || '{}'); } catch (e) {}
      return {
        count: Number(store[k] || 0),
        nodes: document.querySelectorAll('#content .new-question-attempts').length,
        answered: filteredQuestions.find(x => x._key === k)._answered
      };
    }, key);
    check('F1 答题后计数仍写入 localStorage（备份/迁移不受影响）', st.count >= 1, 'count=' + st.count);
    check('F2 但页面依旧不渲染「做过 N 次」节点', st.nodes === 0, 'nodes=' + st.nodes);
    check('F3 答题状态本身正常记录', st.answered === 'B', 'answered=' + st.answered);
    await page.close();
  }

  check('G1 全程无 JS 报错', allErrs.length === 0, allErrs.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
