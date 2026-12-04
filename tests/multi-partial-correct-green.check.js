/*
 * 回归：多选题「少选」时，已选中的正解必须仍然标绿 —— 2026-12-04
 *
 * 用户反馈（原始场景：答案 ACD，只选了 AC）：
 *   A 明明属于正确答案、我也选了它，却被标成红色，看起来像全错。
 *   期望：正确答案一律绿色；只有「选了但不是答案」的项才红。
 *
 * 根因：submitMultipleChoice 的即时上色把「少选 ⇒ 已选项一律标红」写死了
 *       （注释原文：少选/错选时，已选选项一律标红），而翻页/切筛选后重新渲染
 *       走的是 renderQuestions 的「correct 全绿」分支 —— 同一份作答两套颜色。
 *
 * 断言：
 *   A. 夹具确实是多选题；
 *   B. 少选提交后：已选中的正解 = correct + selected-correct（实心绿），且不带 wrong；
 *   C. 漏选的正解 = correct（浅绿），不带 wrong；
 *   D. 未选的非正解项不带任何判题类（中性）；
 *   E. 交卷当场就有「正确答案 / 你的答案」判词，且带漏选明细；
 *   F. 重新渲染后与交卷当场配色一致（这是同一份作答，不允许两套颜色）；
 *   G. 全选对时两项都是实心绿，判词为「回答正确」；
 *   H. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/multi-partial-correct-green.check.js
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

const OPTS = ['甲选项内容', '乙选项内容', '丙选项内容', '丁选项内容', '戊选项内容'];

function buildFixture() {
  const qs = [
    {
      id: 'off-mcg-1',
      content: '多选配色测试第一题：关于巡视巡察，下列说法不正确的有（ ）。唯一标识 mcg-1。',
      options: OPTS.slice(),
      answer: ['A', 'C', 'D'],
      analysis: '解析：正确答案 A、C、D。',
      source: '2024年国家公务员录用考试《行测》（副省）第91题'
    },
    {
      id: 'off-mcg-2',
      content: '多选配色测试第二题：关于监督体系，下列说法正确的有（ ）。唯一标识 mcg-2。',
      options: OPTS.slice(),
      answer: ['A', 'C'],
      analysis: '解析：正确答案 A、C。',
      source: '2024年国家公务员录用考试《行测》（副省）第92题'
    }
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcg-'));
  const file = path.join(dir, '行测_多选配色_2题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_多选配色', questionCount: qs.length, questions: qs }));
  return file;
}

const optState = (page, key, letter) => page.evaluate(([k, l]) => {
  const el = document.querySelector('#q-' + k + ' .q-options .option[data-letter="' + l + '"]');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return {
    correct: el.classList.contains('correct'),
    wrong: el.classList.contains('wrong'),
    selectedCorrect: el.classList.contains('selected-correct'),
    selectedWrong: el.classList.contains('selected-wrong'),
    borderColor: cs.borderTopColor,
    color: cs.color
  };
}, [key, letter]);

const verdictState = (page, key) => page.evaluate(k => {
  const el = document.querySelector('#q-' + k + ' .q-verdict');
  if (!el) return { exists: false };
  const ans = el.querySelector('.q-answer');
  const usr = el.querySelector('.q-user-answer');
  return {
    exists: true,
    answer: ans ? ans.textContent.trim() : '',
    answeredShown: ans ? ans.classList.contains('show') : false,
    user: usr ? usr.textContent.trim() : ''
  };
}, key);

const clickLetter = (page, key, letter) => page.evaluate(([k, l]) => {
  const el = document.querySelector('#q-' + k + ' .q-options .option[data-letter="' + l + '"]');
  if (!el) return false;
  el.click();
  return true;
}, [key, letter]);

const submit = (page, key) => page.evaluate(k => {
  const btn = document.querySelector('#q-' + k + ' .q-multi-submit');
  if (!btn) return false;
  btn.click();
  return true;
}, key);

(async () => {
  const fixture = buildFixture();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    const n = await page.evaluate(() => { try { return getZoneQuestions('gk', '__all__').length; } catch (e) { return 0; } });
    if (n >= 2) break;
  }
  await page.evaluate(() => switchZone('gk'));
  await sleep(1500);

  const info = await page.evaluate(() => {
    const qs = (filteredQuestions || []).filter(q => isMultipleChoice(q));
    return qs.map(q => ({
      key: q._key,
      letters: normalizeAnswerLetters(getCorrectLetter(q)),
      optCount: getOptions(q).length
    }));
  });
  check('A1 夹具导入 2 道多选题', info.length === 2, JSON.stringify(info));
  if (info.length !== 2) {
    console.log('\n❌ 前置失败，终止');
    await browser.close();
    process.exit(1);
  }
  const q1 = info[0];
  check('A2 第一题答案被解析为 A,C,D', JSON.stringify(q1.letters) === JSON.stringify(['A', 'C', 'D']), JSON.stringify(q1.letters));
  check('A3 第一题有 5 个选项', q1.optCount === 5, q1.optCount);

  /* ---------- 少选：只选 A、C（漏选 D） ---------- */
  await clickLetter(page, q1.key, 'A');
  await clickLetter(page, q1.key, 'C');
  await sleep(250);
  const draft = await page.evaluate(k => document.querySelectorAll('#q-' + k + ' .option.selected').length, q1.key);
  check('B0 未交卷前 A、C 处于已选状态', draft === 2, draft);
  const okSubmit = await submit(page, q1.key);
  check('B1 找到并点击了「确认答案」', okSubmit === true);
  await sleep(500);

  const a = await optState(page, q1.key, 'A');
  check('B2 已选中的正解 A 带 correct', a && a.correct === true, JSON.stringify(a));
  check('B3 已选中的正解 A 带 selected-correct（实心绿）', a && a.selectedCorrect === true, JSON.stringify(a));
  check('B4 已选中的正解 A 不带 wrong', a && a.wrong === false, JSON.stringify(a));
  const c = await optState(page, q1.key, 'C');
  check('B5 已选中的正解 C 同样标绿', c && c.correct === true && c.selectedCorrect === true && c.wrong === false, JSON.stringify(c));

  const d = await optState(page, q1.key, 'D');
  check('C1 漏选的正解 D 带 correct（同样是绿色）', d && d.correct === true, JSON.stringify(d));
  check('C2 漏选的正解 D 不带 wrong', d && d.wrong === false, JSON.stringify(d));
  check('C3 漏选的正解 D 与已选正解同一套绿色标记', d && d.selectedCorrect === true, JSON.stringify(d));

  const b = await optState(page, q1.key, 'B');
  const e = await optState(page, q1.key, 'E');
  check('D1 未选的非正解 B 不带任何判题类',
    b && b.correct === false && b.wrong === false && b.selectedCorrect === false && b.selectedWrong === false, JSON.stringify(b));
  check('D2 未选的非正解 E 不带任何判题类',
    e && e.correct === false && e.wrong === false && e.selectedCorrect === false && e.selectedWrong === false, JSON.stringify(e));

  const v1 = await verdictState(page, q1.key);
  check('E1 交卷当场就有判词节点', v1.exists === true, JSON.stringify(v1));
  check('E2 判词显示正确答案 A, C, D', v1.exists && v1.answer.indexOf('A, C, D') >= 0, v1.answer);
  check('E3 判词显示我的答案 A, C', v1.exists && v1.user.indexOf('你的答案：A, C') >= 0, v1.user);
  check('E4 判词带漏选明细 D', v1.exists && v1.user.indexOf('漏选 D') >= 0, v1.user);

  /* ---------- 重新渲染：配色必须与交卷当场一致 ---------- */
  await page.evaluate(() => { const r = renderQuestions(); if (r && r.then) return r; });
  await sleep(900);
  const a2 = await optState(page, q1.key, 'A');
  check('F1 重新渲染后 A 仍是绿的（correct + selected-correct）',
    a2 && a2.correct === true && a2.selectedCorrect === true && a2.wrong === false, JSON.stringify(a2));
  const c2 = await optState(page, q1.key, 'C');
  check('F2 重新渲染后 C 仍是绿的', c2 && c2.correct === true && c2.selectedCorrect === true && c2.wrong === false, JSON.stringify(c2));
  const d2 = await optState(page, q1.key, 'D');
  check('F3 重新渲染后 D 仍是绿（与交卷当场一致）', d2 && d2.correct === true && d2.wrong === false, JSON.stringify(d2));
  const v1b = await verdictState(page, q1.key);
  check('F4 重新渲染后判词仍带漏选明细', v1b.exists && v1b.user.indexOf('漏选 D') >= 0, v1b.user);

  /* ---------- 全选对 ---------- */
  const q2 = info[1];
  await clickLetter(page, q2.key, 'A');
  await clickLetter(page, q2.key, 'C');
  await sleep(200);
  await submit(page, q2.key);
  await sleep(500);
  const a3 = await optState(page, q2.key, 'A');
  check('G1 全对时 A 实心绿', a3 && a3.correct === true && a3.selectedCorrect === true && a3.wrong === false, JSON.stringify(a3));
  const v2 = await verdictState(page, q2.key);
  check('G2 全对时判词为「回答正确」', v2.exists && v2.answer.indexOf('回答正确') >= 0, v2.answer);
  check('G3 全对时判词不带你的答案行', v2.exists && !v2.user, v2.user);

  check('H1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fail === 0 ? '✅ 全部通过 ' + pass + ' 项' : '❌ 失败 ' + fail + ' / ' + (pass + fail) + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
