// 同名文件「合并导入」回归（2026-11-30）
// 场景：同一个文件名在题库上新版本后重新导入（用户核心担心：会不会弄丢老题进度）
// 旧行为：确认覆盖 → 删旧文件 + 快照重建（进度按身份键接回，有丢失风险面）
// 新行为：普通题库同名 → 直接合并导入（非破坏性）：
//   · 老题一律不动，进度 key（'f'+id+'_q'+序号）不变
//   · 内容有变的旧题就地刷新（进度保留）
//   · 真正的新题追加进原文件末尾
//   · 申论/综应整卷仍走「快照+覆盖」（试卷壳无稳定身份键，不在本测试范围）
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
    id: 't' + i,
    content: '合并测试第' + i + '题：下列关于某方面的说法正确的是？题干需要足够独特以区分不同题目，附加指纹 xyz-' + i + '。',
    options: ['甲选项内容' + i, '乙选项内容' + i, '丙选项内容' + i, '丁选项内容' + i],
    answer: answer || 'A',
    analysis: '解析第' + i + '题'
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-'));
  // v1：全新文件 6 题
  const v1 = { questions: Array.from({ length: 6 }, (_, i) => mkQ(i, 'A')) };
  // v2：同名文件更新版 = 前 5 题原样 + 第 6 题答案改了（A→C，走就地刷新）+ 2 道新题（追加）
  const v2 = {
    questions: [
      ...Array.from({ length: 5 }, (_, i) => mkQ(i, 'A')),
      mkQ(5, 'C'),
      mkQ(100, 'B'), mkQ(101, 'D')
    ]
  };
  const fx = path.join(tmp, '行测合并测试_6题.json');
  fs.writeFileSync(fx, JSON.stringify(v1));   // v1：6 题
  // 注意：f2 不提前写 —— v2 要在 v1 导入之后再原地覆盖同一文件（模拟「文件上新后重新导入」）

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');

  // ---- 首次导入（全新，无同名）----
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  let st = await p.evaluate(() => ({
    files: index.gk.length,
    fid: index.gk[0] && index.gk[0].id,
    n: db.gk[index.gk[0].id] ? db.gk[index.gk[0].id].questions.length : -1
  }));
  check('首次导入：1 个文件 6 题', st.files === 1 && st.n === 6, JSON.stringify(st));
  const fid = st.fid;
  // 直接在内存里给第 1 题标记「已做」（模拟用户做过题）
  await p.evaluate(fid => { db.gk[fid].answered['f' + fid + '_q0'] = { choice: 1 }; }, fid);

  // ---- 同名同内容再导入 → 合并：不建新文件、不重复写题、进度不动 ----
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  st = await p.evaluate(fid => ({
    files: index.gk.length,
    same: index.gk[0].id === fid,
    n: db.gk[fid].questions.length,
    ans: db.gk[fid].answered['f' + fid + '_q0'] !== undefined
  }), fid);
  check('同名再导入：仍是 1 个文件、文件 id 不变、6 题', st.files === 1 && st.same && st.n === 6, JSON.stringify(st));
  check('同名再导入：q0 做题记录保留', st.ans, JSON.stringify(st));

  // ---- 同名「更新版」导入：老题不动 + 内容刷新 + 新题追加 ----
  fs.writeFileSync(fx, JSON.stringify(v2));   // 文件上新：原地覆盖为 v2（8 题）
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  st = await p.evaluate(fid => {
    const f = db.gk[fid];
    return {
      n: f.questions.length,
      ans: f.answered['f' + fid + '_q0'] !== undefined,
      q5answer: f.questions[5] ? (f.questions[5].answer || f.questions[5].correctAnswer) : null,
      hasNew: f.questions.some(q => q.id === 't100') && f.questions.some(q => q.id === 't101'),
      oldIntact: f.questions[0] && f.questions[0].id === 't0' && f.questions[4] && f.questions[4].id === 't4',
      idxCount: index.gk[0].count
    };
  }, fid);
  check('更新版合并：8 题（6 老 + 2 新追加，无重复）', st.n === 8, JSON.stringify(st));
  check('更新版合并：老题做题记录保留（key 未变）', st.ans, JSON.stringify(st));
  check('更新版合并：老题顺序未动（t0..t4 原位）', st.oldIntact, JSON.stringify(st));
  check('更新版合并：内容有变的第 6 题已就地刷新（答案 A→C）', st.q5answer === 'C', 'answer=' + st.q5answer);
  check('更新版合并：2 道新题已追加', st.hasNew, JSON.stringify(st));
  check('更新版合并：index.count 记账 8', st.idxCount === 8, 'count=' + st.idxCount);
  check('全程无 JS 报错', errs.length === 0, errs.join('|'));

  console.log('\n弹窗记录：\n' + (dialogs.join('\n----\n') || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
