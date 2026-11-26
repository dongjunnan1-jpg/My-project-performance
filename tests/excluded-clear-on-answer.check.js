/**
 * 回归：揭晓答案后，被「长按排除」的正解不能还划着删除线 —— 2026-11-26
 *
 * 用户诉求：做题时长按排除某选项，答错后正确答案正是被排除的那个，
 *           但灰底 + 删除线还留在正解上，看不清到底哪个才是正确答案。
 *
 * 断言：
 *   A. 长按 0.5s 确实能排除选项（灰 + 删除线）；
 *   B. 单选答错后：正确答案去掉 excluded / 删除线 / 灰底 opacity，且带 correct 类；
 *   C. 用户所选的错误选项同样去掉 excluded；
 *   D. 其它被排除的错误选项仍保留划线（不误清，复习时还看得出自己排除过什么）；
 *   E. 多选题：提交后未被选的正确答案也清掉划线；
 *   F. 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/excluded-clear-on-answer.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'excluded-clear-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const singles = src.questions.slice(0, 10).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  // 合成一道多选题：choice 传数组即被 isMultipleChoice 判为多选
  // 注意源题必须与上面 10 道不同 —— 克隆同一道会被导入端按 id 去重，多选直接消失
  const multi = JSON.parse(JSON.stringify(src.questions[30] || src.questions[5]));
  multi.id = String(multi.id) + '_multi';
  multi.source = '2024年国家公务员录用考试《行测》（副省）第99题';
  multi.correctAnswer = { choice: ['1', '3'], type: 201 };
  multi.type = 2;
  const out = singles.concat([multi]);
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_排除划线测试' + out.length + '题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_排除划线测试', questionCount: out.length, questions: out }));
  return file;
}

// 长按排除（真实 pointerdown → 500ms → pointerup）
async function longPress(p, key, letter) {
  const c = await p.evaluate(([k, l]) => {
    const el = document.querySelector('#q-' + k + ' .q-options .option[data-letter="' + l + '"]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, [key, letter]);
  if (!c) return false;
  await sleep(150);
  await p.mouse.move(c.x, c.y);
  await p.mouse.down();
  await sleep(650);
  await p.mouse.up();
  await sleep(200);
  return true;
}

async function clickOption(p, key, letter) {
  const c = await p.evaluate(([k, l]) => {
    const el = document.querySelector('#q-' + k + ' .q-options .option[data-letter="' + l + '"]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, [key, letter]);
  if (!c) return false;
  await sleep(150);
  await p.mouse.click(c.x, c.y);
  await sleep(500);
  return true;
}

const optState = (p, key, letter) => p.evaluate(([k, l]) => {
  const el = document.querySelector('#q-' + k + ' .q-options .option[data-letter="' + l + '"]');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return {
    excluded: el.classList.contains('excluded'),
    dataExcluded: el.dataset.excluded || '',
    lineThrough: (cs.textDecorationLine || '').indexOf('line-through') >= 0,
    opacity: Number(cs.opacity),
    correct: el.classList.contains('correct'),
    wrong: el.classList.contains('wrong')
  };
}, [key, letter]);

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 11) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1200);

  // 找一道单选题 + 一道多选题
  const info = await p.evaluate(() => {
    const qs = filteredQuestions;
    const multi = qs.find(q => isMultipleChoice(q));
    const single = qs.find(q => !isMultipleChoice(q) && getOptions(q).length >= 4);
    const pickLetters = (q, exclude) => getOptions(q).map((o, i) => ['A', 'B', 'C', 'D', 'E', 'F'][i]).filter(l => exclude.indexOf(l) < 0);
    const sc = single ? getCorrectLetter(single) : '';
    const sl = Array.isArray(sc) ? sc[0] : sc;
    const wrongs = single ? pickLetters(single, [sl]) : [];
    const mc = multi ? getCorrectLetter(multi) : '';
    const mcArr = Array.isArray(mc) ? mc : [mc];
    const mcWrong = multi ? pickLetters(multi, mcArr)[0] : '';
    return {
      singleKey: single ? single._key : null,
      singleCorrect: sl,
      singleWrongA: wrongs[0],
      singleWrongB: wrongs[1],
      multiKey: multi ? multi._key : null,
      multiCorrect: mcArr,
      multiWrong: mcWrong,
      hasMultiSubmit: multi ? !!document.querySelector('#q-' + multi._key + ' .q-multi-submit') : false
    };
  });
  console.log('  单选:', info.singleKey, '正解', info.singleCorrect, '错误项', info.singleWrongA, info.singleWrongB);
  console.log('  多选:', info.multiKey, '正解', JSON.stringify(info.multiCorrect), '错误项', info.multiWrong, '有交卷按钮', info.hasMultiSubmit);

  check('A0 找到单选题与多选题', !!info.singleKey && !!info.multiKey && !!info.singleWrongA && !!info.singleWrongB);

  // —— A. 长按排除正解 + 一个错误项 ——
  await longPress(p, info.singleKey, info.singleCorrect);
  await longPress(p, info.singleKey, info.singleWrongB);   // 这个故意保留，用来验证「不误清」
  let st = await optState(p, info.singleKey, info.singleCorrect);
  check('A1 长按后正解被排除（灰 + 删除线）', st.excluded && st.lineThrough && st.opacity < 0.6, JSON.stringify(st));
  const stB = await optState(p, info.singleKey, info.singleWrongB);
  check('A2 长按后另一个错误项也被排除', stB.excluded && stB.lineThrough, JSON.stringify(stB));

  // —— B / C / D：答错（选另一个错误项） ——
  await clickOption(p, info.singleKey, info.singleWrongA);
  const answered = await p.evaluate(k => {
    const q = filteredQuestions.find(x => x._key === k);
    return q ? q._answered : null;
  }, info.singleKey);
  check('B0 已生成作答记录', answered === info.singleWrongA, String(answered));

  st = await optState(p, info.singleKey, info.singleCorrect);
  check('B1 正解不再带 excluded', st.excluded === false && st.dataExcluded === '', JSON.stringify(st));
  check('B2 正解没有删除线', st.lineThrough === false);
  check('B3 正解不再被灰掉（opacity≈1）', st.opacity > 0.9, st.opacity);
  check('B4 正解带 correct 标记', st.correct === true);

  const stChosen = await optState(p, info.singleKey, info.singleWrongA);
  check('C1 所选错误项不带 excluded', stChosen.excluded === false, JSON.stringify(stChosen));
  check('C2 所选错误项带 wrong 标记', stChosen.wrong === true);

  const stKept = await optState(p, info.singleKey, info.singleWrongB);
  check('D1 未涉及的被排除项保留划线', stKept.excluded === true && stKept.lineThrough === true, JSON.stringify(stKept));

  // —— E. 多选题：排除一个未被选的正确答案，提交后应清掉 ——
  if (info.multiCorrect.length >= 2 && info.multiWrong) {
    const unselected = info.multiCorrect[1];         // 只选第一个正解 → 少选 = 错
    await longPress(p, info.multiKey, unselected);
    const pre = await optState(p, info.multiKey, unselected);
    check('E0 多选：正解之一已被排除', pre.excluded === true, JSON.stringify(pre));
    await clickOption(p, info.multiKey, info.multiCorrect[0]);
    await p.evaluate(k => submitMultipleChoice(k), info.multiKey);
    await sleep(600);
    const post = await optState(p, info.multiKey, unselected);
    check('E1 多选提交后该正解不再划线', post.excluded === false && post.lineThrough === false, JSON.stringify(post));
    check('E2 多选提交后该正解带 correct', post.correct === true);
  } else {
    console.log('  （多选题正解不足 2 项，跳过 E）');
  }

  check('F1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
