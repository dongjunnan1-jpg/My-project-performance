// 同名文件「合并导入」回归（2026-12-11）：原文件正文已释放（轻量壳）时仍能合并
// 复现的线上故障：
//   模考分区 2.5 万题，按需加载把正文释放成轻量壳（只有 index 标量，没有 questions）。
//   用户上传同名「粉笔模考 时政合集」→ addNew(ef) 的合并分支拿不到正文数组 →
//   弹「合并失败：找不到原文件记录，请改用其他文件名导入。」（记录其实在，只是正文不在内存）
// 期望：合并前先把正文从 IDB 读回，老题与进度原样保留，新题正常追加，不新建同名副本。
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
    id: 'rb' + i,
    content: '轻量壳合并第' + i + '题：关于该事项的表述正确的是？唯一指纹 shell-' + i + '，用于区分题目。',
    options: ['选项甲' + i, '选项乙' + i, '选项丙' + i, '选项丁' + i],
    answer: answer || 'A',
    analysis: '解析第' + i + '题'
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-shell-'));
  const v1 = { questions: Array.from({ length: 6 }, (_, i) => mkQ(i, 'A')) };
  const v2 = { questions: [...Array.from({ length: 6 }, (_, i) => mkQ(i, 'A')), mkQ(200, 'B'), mkQ(201, 'C')] };
  const fx = path.join(tmp, '模考时政合集_6题.json');
  fs.writeFileSync(fx, JSON.stringify(v1));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'mk');

  // ---- 首次导入 ----
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2500);
  let st = await p.evaluate(() => ({
    files: index.mk.length,
    fid: index.mk[0] && index.mk[0].id,
    n: db.mk[index.mk[0].id] && Array.isArray(db.mk[index.mk[0].id].questions)
      ? db.mk[index.mk[0].id].questions.length : -1
  }));
  check('首次导入：1 个文件 6 题', st.files === 1 && st.n === 6, JSON.stringify(st));
  const fid = st.fid;

  // 写一条真实作答到权威 state，再释放正文（模拟「大分区按需加载后的常态」）
  await p.evaluate(async fid => {
    await saveQuestionStates('mk', String(fid), { ['f' + fid + '_q0']: { choice: 1 } });
    releaseZoneBodies('mk');
  }, fid);
  st = await p.evaluate(fid => {
    const f = db.mk[fid];
    return { isShell: f && f._bodyReleased === true, hasQuestions: !!(f && Array.isArray(f.questions)) };
  }, fid);
  check('前置：正文已释放为轻量壳（无 questions 数组）', st.isShell && !st.hasQuestions, JSON.stringify(st));

  // ---- 同名「更新版」导入（正文不在内存）----
  fs.writeFileSync(fx, JSON.stringify(v2));
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(3500);
  st = await p.evaluate(fid => {
    const f = db.mk[fid];
    return {
      files: index.mk.length,
      sameId: index.mk[0] && index.mk[0].id === fid,
      isShell: !!(f && f._bodyReleased === true),
      n: f && Array.isArray(f.questions) ? f.questions.length : -1,
      ans: !!(f && f.answered && f.answered['f' + fid + '_q0'] !== undefined),
      hasNew: !!(f && Array.isArray(f.questions) && f.questions.some(q => q.id === 'rb200') && f.questions.some(q => q.id === 'rb201')),
      idxCount: index.mk[0] && index.mk[0].count
    };
  }, fid);
  check('壳态合并：不新建同名副本（仍 1 个文件、id 不变）', st.files === 1 && st.sameId, JSON.stringify(st));
  check('壳态合并：未报「找不到原文件记录」', !dialogs.some(m => m.indexOf('找不到原文件记录') >= 0), dialogs.join('|'));
  check('壳态合并：6 老题 + 2 新题 = 8 题', st.n === 8, JSON.stringify(st));
  check('壳态合并：新题已进正文', st.hasNew, JSON.stringify(st));
  check('壳态合并：q0 作答未丢（state 水合）', st.ans, JSON.stringify(st));
  check('壳态合并：index.count 记账 8', st.idxCount === 8, 'count=' + st.idxCount);

  // ---- 落盘校验：重新加载正文后仍是 8 题（合并没有写回壳）----
  st = await p.evaluate(async fid => {
    releaseZoneBodies('mk');
    const f = await loadQuestionFile('mk', String(fid));
    return { n: f && Array.isArray(f.questions) ? f.questions.length : -1 };
  }, fid);
  check('IDB 落盘：重新载入仍是 8 题（未被壳覆盖）', st.n === 8, JSON.stringify(st));

  // ---- 源码级：申论/综应覆盖分支也必须先读回正文再快照 ----
  const src = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  check('源码：新增正文就绪闸门 ensureFileBodyLoaded',
    /function ensureFileBodyLoaded\(zone, fileId\)/.test(src), '未找到函数定义');
  /* [CATFIX 2026-12-13] addNew 改为 async，并统一经 __runAddNew 调用（异常兜底）；
     闸门语义不变：ensureFileBodyLoaded 成功后才合并。 */
  check('源码：普通题库合并分支走闸门',
    /ensureFileBodyLoaded\(zone, ef\.id\)\.then\(function\(\)\{\s*\n\s*__runAddNew\(ef\);/.test(src), '合并分支未接闸门');
  check('源码：申论/综应覆盖分支走闸门',
    /ensureFileBodyLoaded\(zone, ef\.id\)\.catch\(function\(e\)\{[\s\S]{0,800}?buildRescueSnapshot/.test(src), '覆盖分支未接闸门');

  check('全程无 JS 报错', errs.length === 0, errs.join('|'));
  console.log('\n弹窗记录：\n' + (dialogs.join('\n----\n') || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
