// 判断题作答「刷新后丢失」回归（2026-12-13）
// 现象：无选项判断题点 ✅/❌ 当场有判词，刷新后回到「未做」，「已做」分类也不收录。
// 根因：selectJudgeOption 走 file.answered + saveFile() 的旧路径，绕过作答权威源
//       state:<zone>:<fileId>；loadAll / loadQuestionFile 的 hydrateAnsweredState()
//       会用 state 覆盖 f.answered ⇒ 只写 file 的那一笔被抹掉。
// 复现条件（本夹具刻意还原）：同一份试卷里既有选择题（写过 state）又有判断题。
// 期望：判断题作答进入 state、刷新后仍在、「已做」命中、「未做」不命中。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}

// 选择题（先把 state 建起来：state 存在才会触发"水合覆盖 file.answered"这条路径）
function choiceQ() {
  return {
    id: 'judge-fix-choice-1',
    type: 1,
    source: '2026下半年省考第十季行测模考大赛（广东卷）第1题',
    bigCategory: '政治理论', subCategory: '政治理论', leafCategory: '政治理论',
    content: '<p>下列表述正确的是（ ）。</p>',
    accessories: [{ options: ['甲', '乙', '丙', '丁'], type: 1 }],
    correctAnswer: { answer: 'A', type: 1 },
    keypoints: [],
    solution: '<p>正确答案为A。故选A。</p>'
  };
}
// 无选项判断题（真实记录形态：correctAnswer = {answer:'<p>错误</p>', type:203}）
function judgeQ() {
  return {
    id: 'judge-fix-tf-2',
    source: '2026下半年省考第十季行测模考大赛（广东卷）第2题',
    bigCategory: '政治理论', subCategory: '政治理论', leafCategory: '政治理论',
    content: '<p>国家强盛、民族复兴需要物质文明的积累，也需要精神文明的升华，有文化自信的民族，才能立得住、站得稳、行得远。（ ）</p>',
    correctAnswer: { answer: '<p>错误</p>', type: 203 },
    accessories: [],
    keypoints: [],
    questionMeta: { id: 99, wrongCount: 0, totalCount: 0, mostWrongAnswer: null, correctRatio: 99.14 },
    solution: '<p>本题考查政治理论。</p><p>该表述错误，文化自信不是民族立得住的唯一条件。</p><p>故表述错误。</p>'
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-state-'));
  const fx = path.join(tmp, '判断题作答持久化_2题.json');
  fs.writeFileSync(fx, JSON.stringify({ questions: [choiceQ(), judgeQ()] }));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); try { await d.accept(); } catch (e) {} });
  p.setDefaultTimeout(30000);
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(3000);

  const fid = await p.evaluate(() => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && String(q.id) === 'judge-fix-tf-2');
    return rec ? String(rec._fileId) : null;
  });
  check('夹具已导入：判断题找到所属 fileId', !!fid, String(fid));

  // 1) 先答选择题 —— 这一步写出 state:<zone>:<fileId>，把"水合覆盖"条件造出来
  const cKey = await p.evaluate(() => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && String(q.id) === 'judge-fix-choice-1');
    return rec ? rec._key : null;
  });
  await p.evaluate(k => {
    const el = document.getElementById('q-' + k);
    if (el) el.querySelectorAll('.q-options .option')[0].click();
  }, cKey);
  await sleep(800);
  const r1 = await p.evaluate(async (f) => {
    const st = await idbGet('state:gk:' + f);
    return { exists: !!st, keys: st ? Object.keys(st) : [] };
  }, fid);
  check('选择题作答后 state 键已建立（复现前提就位）', r1.exists && r1.keys.length >= 1, JSON.stringify(r1));

  // 2) 再答判断题
  const jKey = await p.evaluate(() => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && String(q.id) === 'judge-fix-tf-2');
    return rec ? rec._key : null;
  });
  await p.evaluate(k => {
    const box = document.querySelector('#q-' + k + ' .judge-box');
    const btn = box && box.querySelector('.judge-btn[data-v="错"]');
    if (btn) btn.click();
  }, jKey);
  await sleep(900);

  const r2 = await p.evaluate(async (a) => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && q._key === a.k);
    const st = await idbGet('state:gk:' + a.f);
    return {
      answered: rec ? rec._answered : undefined,
      stored: st && st[a.k] !== undefined ? st[a.k] : undefined,
      isCorrect: rec ? isAnsweredCorrect(rec) : null,
      boxText: (document.querySelector('#q-' + a.k + ' .judge-box') || {}).innerText || ''
    };
  }, { k: jKey, f: fid });
  check('作答当场：_answered 记为「错」', String(r2.answered) === '错', JSON.stringify(r2));
  check('作答当场：判分正确（isAnsweredCorrect === true）', r2.isCorrect === true, JSON.stringify(r2));
  check('作答当场：已落盘到 state:<zone>:<fileId>', String(r2.stored) === '错', JSON.stringify(r2));

  // 3) 刷新（等价于用户「关掉再打开」）
  await p.reload({ waitUntil: 'load', timeout: 120000 });
  await sleep(3000);
  const r3 = await p.evaluate(async (a) => {
    const recs = getZoneQuestions('gk', '__all__');
    const rec = recs.find(q => q && q._key === a.k);
    const st = await idbGet('state:gk:' + a.f);
    const box = document.querySelector('#q-' + a.k + ' .judge-box');
    return {
      found: !!rec,
      answered: rec ? rec._answered : undefined,
      isCorrect: rec ? isAnsweredCorrect(rec) : null,
      storedAfter: st && st[a.k] !== undefined ? st[a.k] : undefined,
      boxCount: (document.querySelectorAll('.judge-box').length),
      boxText: box ? box.innerText.replace(/\s+/g, ' ').trim() : '(无 judge-box)'
    };
  }, { k: jKey, f: fid });
  check('刷新后：state 里仍有该题作答', String(r3.storedAfter) === '错', JSON.stringify(r3));
  check('刷新后：_answered 未丢失', String(r3.answered) === '错', JSON.stringify(r3));
  check('刷新后：仍判为回答正确', r3.isCorrect === true, JSON.stringify(r3));
  check('刷新后：界面直接显示判词而不是重新给按钮', r3.boxCount >= 1 && r3.boxText.indexOf('回答正确') >= 0, JSON.stringify(r3));

  // 4) 「已做 / 未做」分类口径
  const r4 = await p.evaluate((a) => {
    const old = filterState.status;
    filterState.status = 'answered';
    const inAnswered = getFiltered(true).some(q => q && q._key === a.k);
    filterState.status = 'unanswered';
    const inUnanswered = getFiltered(true).some(q => q && q._key === a.k);
    filterState.status = old;
    return { inAnswered, inUnanswered };
  }, { k: jKey });
  check('「已做」分类命中该判断题', r4.inAnswered === true, JSON.stringify(r4));
  check('「未做」分类不再命中该判断题', r4.inUnanswered === false, JSON.stringify(r4));

  // 5) 静态闸门：断言判断题不再走 file.answered + saveFile 的旧路径
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const m = html.match(/function\s+selectJudgeOption\s*\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  check('静态：selectJudgeOption 仍存在', !!m, '');
  if (m) {
    check('静态：判断题改走 saveQuestionState（state 权威源）', /saveQuestionState\s*\(/.test(m[1]), m[1].slice(0, 300));
    check('静态：判断题不再 saveFile 回写整份 file', !/saveFile\s*\(\s*activeZone/.test(m[1]), m[1].slice(0, 300));
  }

  check('全程无 JS 报错', errs.length === 0, errs.join(' | '));
  console.log('\n弹窗：' + (dialogs.join(' / ') || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
