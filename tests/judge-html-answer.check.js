// 判断题「参考答案未知」回归（2026-12-03）
// 真实数据形态：correctAnswer = {answer:"<p>错误</p>", type:203}，解析尾部 "<p>故表述错误。</p>"
// 旧行为：HTML 标签让 ^…$ 全串匹配与结尾锚点失配 ⇒ extractJudgeCorrect() 返回 '' ⇒ 显示「参考答案未知」
// 期望：答案能解析成「错」，作答后判分正确，视图记录也能判（分区统计不再算错）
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

// 真实记录（取自 行测真题_常识判断_7198题.json，题号 143 / id 4756564）
function realJudgeQ() {
  return {
    id: 'off-judge-4756564',
    source: '2017年天津市选调生选拔考试 综合知识试卷（精选）第143题',
    bigCategory: '常识判断', subCategory: '法律常识', leafCategory: '行政复议',
    content: '<p>某市国税局对该市一家企业做出罚款处罚，该企业不服，向市政府请求复议，市政府予以受理并作出复议决定。</p>',
    correctAnswer: { answer: '<p>错误</p>', type: 203 },
    accessories: [],
    keypoints: [],
    questionMeta: { id: 4756564, wrongCount: 0, totalCount: 0, mostWrongAnswer: null, correctRatio: 0 },
    solution: '<p>本题考查法律常识。</p><p>该市政府予以受理并作出复议决定的做法错误。根据《中华人民共和国行政复议法》第二十七条规定：“对海关、金融、外汇管理等实行垂直领导的行政机关、税务和国家安全机关的行政行为不服的，向上一级主管部门申请行政复议。”</p><p>题中，某市国税局对该市一家企业作出罚款处罚，该企业不服的，应当向上一级主管部门，即省国税局申请行政复议，市政府并无受理权限。</p><p>故表述错误。</p>'
  };
}
// 对照组：无选项且答案缺失、解析也没有结论句 → 应维持「参考答案未知」，不能被乱猜
function unknownJudgeQ() {
  return {
    id: 'off-judge-unknown-1',
    source: '2018年某省事业单位 综合知识第1题',
    bigCategory: '常识判断', subCategory: '法律常识', leafCategory: '未分类',
    content: '<p>这是一个没有给出答案也没有结论句的判断题。</p>',
    solution: '<p>这里只讲背景，不下结论。</p>',
    accessories: [], keypoints: []
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-'));
  const fx = path.join(tmp, '行测判断题回归_2题.json');
  fs.writeFileSync(fx, JSON.stringify({ questions: [realJudgeQ(), unknownJudgeQ()] }));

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

  // 1) 解析层：正确答案能否判出「错」
  const r1 = await p.evaluate(() => {
    const raw = db.gk[index.gk[0].id].questions.filter(Boolean);
    return raw.map(q => ({ id: String(q.id), jc: window.__extractJudgeCorrect(q) }));
  });
  check('解析层：真实判断题判出「错」', r1[0] && r1[0].jc === '错', JSON.stringify(r1));
  check('解析层：无答案无结论的题仍为空（不乱猜）', r1[1] && r1[1].jc === '', JSON.stringify(r1));

  // 2) 视图记录：_qzJudge 随记录带上
  const r2 = await p.evaluate(() => {
    const recs = getZoneQuestions('gk', '__all__').filter(q => q && String(q.id || '').indexOf('off-judge') === 0);
    return recs.map(q => ({ id: String(q.id), judge: q._qzJudge || '', raw: q._qzCorrectRaw }));
  });
  check('视图记录：_qzJudge 已预算为「错」', r2.some(x => x.judge === '错'), JSON.stringify(r2));

  // 3) 界面：卡片不再显示「参考答案未知」
  const r3 = await p.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll('.judge-box'));
    return {
      boxes: boxes.length,
      texts: boxes.map(b => b.innerText.replace(/\s+/g, ' ').trim()),
      icons: boxes.map(b => !!b.querySelector('.judge-btn[data-v="对"] svg.ui-ico[data-ico="check-circle"]') && !!b.querySelector('.judge-btn[data-v="错"] svg.ui-ico[data-ico="x-circle"]')),
      unknowns: (document.body.innerText.match(/参考答案未知/g) || []).length
    };
  });
  check('界面：判断题已注入作答按钮（文字 正确/错误 + SVG 勾叉图标）', r3.boxes >= 2 && r3.texts.every(t => t.indexOf('正确') >= 0 && t.indexOf('错误') >= 0 && !/[✅❌]/.test(t)) && r3.icons.every(x => x), JSON.stringify(r3));
  check('界面：未作答的可判题不出现「参考答案未知」', r3.unknowns === 0, JSON.stringify(r3));

  // 4) 作答判分：应选「错误」，点错按钮要判对
  const key = await p.evaluate(() => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && String(q.id) === 'off-judge-4756564');
    return rec ? rec._key : null;
  });
  await p.evaluate(k => {
    const box = document.querySelector('#q-' + k + ' .judge-box');
    const btn = box.querySelector('.judge-btn[data-v="错"]');
    btn.click();
  }, key);
  await sleep(600);
  const r4 = await p.evaluate(k => {
    const box = document.querySelector('#q-' + k + ' .judge-box');
    const rec = getZoneQuestions('gk', '__all__').find(q => q && q._key === k);
    const stored = (db.gk[rec._fileId] && db.gk[rec._fileId].answered) ? db.gk[rec._fileId].answered[k] : undefined;
    return {
      boxText: box ? box.innerText.replace(/\s+/g, ' ').trim() : '(no box)',
      isCorrect: isAnsweredCorrect(rec),
      stored: stored,
      wrong: !!(wrongSet.gk && wrongSet.gk[k])
    };
  }, key);
  check('作答「错误」→ 判定回答正确', r4.boxText.indexOf('回答正确') >= 0 && r4.isCorrect === true, JSON.stringify(r4));
  check('作答「错误」→ 不进错题集', r4.wrong === false, JSON.stringify(r4));

  // 5) 选反：先把作答彻底清掉（进度键在 state:* 里，光删 file.answered 无效），再选「正确」
  await p.evaluate(k => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && q._key === k);
    try { removeQuestionState('gk', rec._fileId, k); } catch (e) {}
    if (db.gk[rec._fileId] && db.gk[rec._fileId].answered) delete db.gk[rec._fileId].answered[k];
    if (wrongSet.gk) delete wrongSet.gk[k];
    saveWrong();
    markAnswersDirty();
    bumpDbEpoch();
    renderAll();
  }, key);
  await sleep(1500);
  await p.evaluate(k => {
    const box = document.querySelector('#q-' + k + ' .judge-box');
    const btn = box.querySelector('.judge-btn[data-v="对"]');
    if (btn) btn.click();
  }, key);
  await sleep(600);
  const r5 = await p.evaluate(k => {
    const box = document.querySelector('#q-' + k + ' .judge-box');
    const rec = getZoneQuestions('gk', '__all__').find(q => q && q._key === k);
    return { boxText: box ? box.innerText.replace(/\s+/g, ' ').trim() : '(no box)', isCorrect: isAnsweredCorrect(rec), wrong: !!(wrongSet.gk && wrongSet.gk[k]) };
  }, key);
  check('作答「正确」→ 判定回答错误 + 进错题集', r5.boxText.indexOf('回答错误') >= 0 && r5.isCorrect === false && r5.wrong === true, JSON.stringify(r5));

  // 6) 分区统计：这道题不应被当成"答错"
  const r6 = await p.evaluate(() => {
    const rec = getZoneQuestions('gk', '__all__').find(q => q && String(q.id) === 'off-judge-4756564');
    return { answered: rec._answered, judge: rec._qzJudge, isCorrect: isAnsweredCorrect(rec) };
  });
  check('分区统计口径：判错是因为真选错，不是因为答案未知', r6.judge === '错' && r6.isCorrect === false && String(r6.answered) === '对', JSON.stringify(r6));

  check('全程无 JS 报错', errs.length === 0, errs.join(' | '));
  console.log('\n弹窗：' + (dialogs.join(' / ') || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
