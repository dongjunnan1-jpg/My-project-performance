// 跨文件重复题迁移回归（2026-12-01）
// 场景（用户提问的原型）：
//   旧文件 A 有 4 题 → 导入不同名的更全文件 B（含 A 的 3 题 + 2 道新题）
//   → 判重的 3 题应整题迁移进 B（连做题记录/收藏），A 腾空后自动删除
//   → 之后删除 A（或 A 已被自动移除）不影响题目与进度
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
    id: 'mg' + i,
    content: '迁移测试第' + i + '题：以下说法正确的是？唯一指纹 mg-' + i + '。',
    options: ['甲选项' + i, '乙选项' + i, '丙选项' + i, '丁选项' + i],
    answer: answer || 'A',
    analysis: '解析' + i
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-'));
  // 文件 A：4 题（t0..t3）
  const A = { questions: [mkQ(0), mkQ(1), mkQ(2), mkQ(3)] };
  // 文件 B（不同名）：t0、t1 原样 + t2 答案改成 C（内容变更）+ t4、t5 两道新题
  const B = { questions: [mkQ(0), mkQ(1), mkQ(2, 'C'), mkQ(4), mkQ(5)] };
  const fa = path.join(tmp, '行测迁移A_4题.json');
  const fb = path.join(tmp, '行测迁移B_5题.json');
  fs.writeFileSync(fa, JSON.stringify(A));
  fs.writeFileSync(fb, JSON.stringify(B));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');

  // ---- 导入 A，做 2 题、收藏 1 题 ----
  await p.setInputFiles('#fileInput', [fa]);
  await sleep(2500);
  const fidA = await p.evaluate(() => index.gk[0].id);
  await p.evaluate(fid => {
    db.gk[fid].answered['f' + fid + '_q0'] = { choice: 2 };
    db.gk[fid].answered['f' + fid + '_q1'] = { choice: 1 };
    favorites.gk['f' + fid + '_q0'] = true;
    saveFav();
    markAnswersDirty();
  }, fidA);
  check('A 导入：4 题', await p.evaluate(() => db.gk[index.gk[0].id].questions.filter(Boolean).length === 4));

  // ---- 导入 B（不同名，含 3 道重复）----
  await p.setInputFiles('#fileInput', [fb]);
  await sleep(2500);
  const st1 = await p.evaluate(fidA => {
    const fbEntry = index.gk.find(x => x.id !== fidA);
    const fB = fbEntry ? db.gk[fbEntry.id] : null;
    const fA = db.gk[fidA];
    const newKeyOf = i => 'f' + fbEntry.id + '_q' + i;
    return {
      files: index.gk.length,
      aAlive: !!fA,
      aReal: fA && Array.isArray(fA.questions) ? fA.questions.filter(Boolean).length : -1,
      bId: fbEntry && fbEntry.id,
      bCount: fB ? fB.questions.length : -1,
      bIds: fB ? fB.questions.map(q => q && q.id) : null,
      bAns0: fB ? fB.answered[newKeyOf(0)] : undefined,
      bAns1: fB ? fB.answered[newKeyOf(1)] : undefined,
      bFav0: fB ? !!favorites.gk[newKeyOf(0)] : false,
      bQ2answer: fB && fB.questions[2] ? (fB.questions[2].answer || fB.questions[2].correctAnswer) : null,
      aOldAns0: fA && fA.answered ? fA.answered['f' + fidA + '_q0'] : 'fA-missing',
      bIdxCount: fbEntry ? fbEntry.count : -1
    };
  }, fidA);
  console.log('迁移后状态:', JSON.stringify(st1, null, 1));
  check('迁移：A 的 3 道重复题已迁入 B（B 有 5 题）', st1.bCount === 5, JSON.stringify(st1.bIds));
  check('迁移：B 题目顺序 = t0,t1,t2,t4,t5', JSON.stringify(st1.bIds) === JSON.stringify(['mg0','mg1','mg2','mg4','mg5']), JSON.stringify(st1.bIds));
  check('迁移：t2 答案已是新内容（C）', st1.bQ2answer === 'C', 'answer=' + st1.bQ2answer);
  check('迁移：q0/q1 做题记录换键跟进 B', st1.bAns0 !== undefined && st1.bAns1 !== undefined, JSON.stringify({ bAns0: st1.bAns0, bAns1: st1.bAns1 }));
  check('迁移：收藏跟进 B', st1.bFav0 === true);
  check('迁移：A 只剩 1 道真题（t3），其余为占位', st1.aAlive && st1.aReal === 1, 'aReal=' + st1.aReal);
  check('迁移：A 的旧进度键已清掉', st1.aOldAns0 === undefined, String(st1.aOldAns0));

  // ---- 手动删除 A（confirm 弹窗点确认）----
  await p.evaluate(fid => removeFile(fid), fidA);
  await sleep(400);
  const hasModal = await p.evaluate(() => document.getElementById('confirmOverlay').classList.contains('show'));
  if (hasModal) { await p.evaluate(() => document.getElementById('confirmYes').click()); }
  await sleep(1500);
  const st2 = await p.evaluate(st1 => ({
    files: index.gk.length,
    aGone: !db.gk['' + st1.aId] ,
    bCount: db.gk[st1.bId] ? db.gk[st1.bId].questions.filter(Boolean).length : -1,
    bAns0: db.gk[st1.bId] ? db.gk[st1.bId].answered['f' + st1.bId + '_q0'] : undefined,
    zoneTotal: getZoneQuestions('gk', '__all__').length
  }), Object.assign({}, st1, { aId: fidA }));
  console.log('删除 A 后:', JSON.stringify(st2, null, 1));
  check('删除 A：A 已消失', st2.aGone === true, JSON.stringify(st2));
  check('删除 A：B 的 5 道题完好', st2.bCount === 5, 'bCount=' + st2.bCount);
  check('删除 A：B 的做题记录还在', st2.bAns0 !== undefined, JSON.stringify(st2.bAns0));
  check('删除 A：分区内总题数 = 5（无丢失）', st2.zoneTotal === 5, 'total=' + st2.zoneTotal);
  check('全程无 JS 报错', errs.length === 0, errs.join('|'));

  console.log('\n弹窗记录：\n' + (dialogs.join('\n----\n') || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
