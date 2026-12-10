// 备份恢复的 qid 漂移回归（2026-12-11）
// 复现的线上现象：备份 159 条，恢复 124 条、35 条「未找到对应题目」。
// 而按当前字段重算指纹，同一批题库内 158/159 都能对上 ⇒ 失配不是「题目不在库里」，
// 而是**匹配只认库里/备份里存着的旧 _qid**（旧版算法或正文订正后未重算）。
// 本测试锁住四向兜底：
//   ① 库侧存量 qid 陈旧、备份是当前指纹 → 命中
//   ② 备份侧 qid 陈旧、库侧是当前指纹 → 命中（并用别名救回错题集这类只有 qid 的记录）
//   ③ 常规（两侧一致）不受影响
//   ④ 真正不在库里的题仍然如实算「跳过」（不得为了凑数乱配）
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
function mkQ(i, answer) {
  return {
    id: 'dr' + i,
    content: '指纹漂移第' + i + '题：关于该事项的表述正确的是？唯一标记 drift-' + i + '，用于区分。',
    options: ['甲' + i + '项', '乙' + i + '项', '丙' + i + '项', '丁' + i + '项'],
    answer: answer || 'A',
    analysis: '解析' + i
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qid-drift-'));
  const fx = path.join(tmp, '行测指纹漂移_5题.json');
  fs.writeFileSync(fx, JSON.stringify({ questions: [0, 1, 2, 3, 4].map(i => mkQ(i, 'A')) }));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);

  let st = await p.evaluate(() => {
    const f = db.gk[index.gk[0].id];
    return { fid: index.gk[0].id, n: f.questions.length, qids: f.questions.map(q => generateQuestionId(q)) };
  });
  check('前置：5 题已入库', st.n === 5 && st.qids.length === 5, JSON.stringify(st.fid));
  const fid = st.fid;

  // ② 备份侧 qid 陈旧：q1 的 qid 写成旧值，但带 content/options/correctAnswer
  // ① 库侧 qid 陈旧：把库里 q2 的 _qid 改成一个不存在的旧值（并落盘）
  st = await p.evaluate(async ({ fid, qids }) => {
    const f = db.gk[fid];
    f.questions[2]._qid = 'q_stale_lib_2';
    saveFile('gk', fid);
    const backup = {
      _type: 'helium_quiz_backup_v2', version: 2,
      data: { gk: { [fid]: { fileName: '行测指纹漂移_5题.json', questions: [
        { qid: qids[0], answer: 'A', content: f.questions[0].content, options: f.questions[0].options, correctAnswer: 'A' },
        { qid: 'q_stale_bk_1', answer: 'B', content: f.questions[1].content, options: f.questions[1].options, correctAnswer: 'A' },
        { qid: qids[2], answer: 'C', content: f.questions[2].content, options: f.questions[2].options, correctAnswer: 'A' },
        { qid: 'q_totally_absent', answer: 'D', content: '这道题在题库里根本不存在（指纹漂移测试占位）', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A' }
      ] } } },
      wrongSet: { gk: { 'q_stale_bk_1': true } },
      favorites: { gk: { 'q_stale_bk_1': true } },
      attempts: { 'q_stale_bk_1': 3 }
    };
    await importBackupFromObject(backup);
    const ff = db.gk[fid];
    const key = i => 'f' + fid + '_q' + i;
    return {
      ans0: ff.answered[key(0)], ans1: ff.answered[key(1)], ans2: ff.answered[key(2)],
      wrong1: !!(wrongSet.gk && wrongSet.gk[key(1)]),
      fav1: !!(favorites.gk && favorites.gk[key(1)]),
      attempts1: JSON.parse(localStorage.getItem('qz_question_attempts_v1') || '{}')[key(1)],
      msg: (document.querySelector('.ip-text') || {}).textContent || ''
    };
  }, { fid, qids: st.qids });
  check('常规匹配仍生效（q0 恢复）', st.ans0 === 'A', JSON.stringify(st));
  check('备份侧 qid 陈旧 → 重算指纹命中（q1 恢复）', st.ans1 === 'B', JSON.stringify(st));
  check('库侧 qid 陈旧 → 重算指纹命中（q2 恢复）', st.ans2 === 'C', JSON.stringify(st));
  check('陈旧 qid 的错题集经别名恢复', st.wrong1 === true, JSON.stringify(st));
  check('陈旧 qid 的收藏经别名恢复', st.fav1 === true, JSON.stringify(st));
  check('陈旧 qid 的做题次数经别名恢复', st.attempts1 === 3, JSON.stringify(st));
  // [UI 2026-12-11] 恢复结果由 alert 改为页面内结构化弹窗（.rs-*）⇒ 断言改读 DOM。
  //   顺带把「跳过」口径统一成弹窗里的「未匹配」（同一件事，UI 用一个词）。
  const summary = await p.evaluate(() => {
    const box = document.querySelector('.rs-box');
    if (!box) return '(无弹窗)';
    const kpis = Array.from(box.querySelectorAll('.rs-kpi-n')).map(e => e.textContent.trim());
    const rows = Array.from(box.querySelectorAll('.rs-row')).map(r => r.textContent.trim());
    const samples = Array.from(box.querySelectorAll('.rs-sample')).map(e => e.textContent.trim());
    box.parentNode.remove();
    return '匹配成功 ' + kpis[0] + ' 题 / 未匹配 ' + kpis[1] + ' 题 || ' + rows.join(' ; ') + ' || ' + samples.join(' ');
  });
  check('不存在的题仍如实跳过（1 题）', /未匹配 1 题/.test(summary), summary);
  check('匹配成功 3 题', /匹配成功 3 题/.test(summary), summary);

  // 落盘校验：重载后作答仍在（说明写回路径没被新逻辑打断）
  st = await p.evaluate(async fid => {
    releaseZoneBodies('gk');
    const f = await loadQuestionFile('gk', String(fid));
    return { ans1: f.answered['f' + fid + '_q1'], ans2: f.answered['f' + fid + '_q2'] };
  }, fid);
  check('落盘：q1/q2 作答保留', st.ans1 === 'B' && st.ans2 === 'C', JSON.stringify(st));

  check('全程无 JS 报错', errs.length === 0, errs.join('|'));
  console.log('\n弹窗内容：\n' + (summary || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
