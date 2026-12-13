// 导入同名/同 ID 覆盖时「分类字段不生效」回归（2026-12-13）
// 复现的故障链路：
//   07 题级去重按「身份键 → 位置」命中后，必须拿到旧题对象（oq）才能就地刷新；
//   一旦该位置是迁移留下的 null 占位、或该文件正文已被释放成轻量壳，
//   旧代码在 `if(!oq) return;` 处静默返回 —— 新 leafCategory / subCategory 永远进不来，
//   而且这条题会被计成「已存在」，连新题都不算。
// 期望：
//   A. 常规同名合并（正文已释放）→ 分类照常刷新，进度一字节不动；
//   B. 拿不到 oq 的补丁路径 → 从 IDB 读回正文，只覆盖分类字段，进度字段原样保留；
//   C. 源码里不再存在「拿不到 oq 就 return」的丢弃分支。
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
function mkQ(i, leaf, sub) {
  return {
    id: 'cx' + i,
    content: '分类刷新第' + i + '题：下列说法正确的是？唯一指纹 catfix-' + i,
    options: ['甲' + i, '乙' + i, '丙' + i, '丁' + i],
    answer: 'A',
    solution: '解析' + i,
    bigCategory: '判断推理', subCategory: sub || '旧二级', leafCategory: leaf || '旧三级',
    source: '2020年某省考试第' + (i + 1) + '题'
  };
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'catfix-'));
  const fx = path.join(tmp, '模考分类刷新_6题.json');
  fs.writeFileSync(fx, JSON.stringify({ questions: Array.from({ length: 6 }, (_, i) => mkQ(i)) }));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'mk');

  // ---------- A. 首次导入 ----------
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(2600);
  let st = await p.evaluate(() => {
    const fid = (index.mk[0] || {}).id, f = db.mk[fid];
    return { fid, n: f.questions.length, leaf: f.questions[0].leafCategory };
  });
  check('A1 首次导入 6 题、分类为旧值', st.n === 6 && st.leaf === '旧三级', JSON.stringify(st));
  const fid = st.fid;

  // 真实进度：作答 + 收藏 + 错题 + 心得
  await p.evaluate(async fid => {
    await saveQuestionStates('mk', String(fid), { ['f' + fid + '_q0']: { choice: 1 }, ['f' + fid + '_q1']: { choice: 3 } });
    favorites.mk = favorites.mk || {}; favorites.mk['f' + fid + '_q0'] = true; saveFav();
    wrongSet.mk = wrongSet.mk || {}; wrongSet.mk['f' + fid + '_q1'] = true; saveWrong();
    try { saveNote('f' + fid + '_q0', '心得原文'); } catch (e) {}
    releaseZoneBodies('mk');
  }, fid);
  st = await p.evaluate(fid => ({ shell: db.mk[fid]._bodyReleased === true, hasQ: Array.isArray(db.mk[fid].questions) }), fid);
  check('A2 前置：正文已释放为轻量壳', st.shell === true && st.hasQ === false, JSON.stringify(st));

  // ---------- B. 同名重传（只改分类）----------
  fs.writeFileSync(fx, JSON.stringify({ questions: Array.from({ length: 6 }, (_, i) => mkQ(i, '新三级', '新二级')) }));
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(3600);
  const after = await p.evaluate(async fid => {
    const f = db.mk[fid];
    const mem = f.questions.map(q => q && q.leafCategory);
    const disk = await loadQuestionFile('mk', String(fid));
    return {
      files: index.mk.length, sameId: (index.mk[0] || {}).id === fid, n: f.questions.length,
      mem, diskLeaf: disk.questions.map(q => q.leafCategory),
      ans: !!(f.answered && f.answered['f' + fid + '_q0']),
      ans1: !!(f.answered && f.answered['f' + fid + '_q1']),
      fav: !!(favorites.mk && favorites.mk['f' + fid + '_q0']),
      wrong: !!(wrongSet.mk && wrongSet.mk['f' + fid + '_q1']),
      note: (essayNotesCache && essayNotesCache['f' + fid + '_q0']) || null,
      leafOpts: [...document.querySelectorAll('#leafTypeFilter option')].map(o => o.textContent.trim())
    };
  }, fid);
  check('B1 同名合并：不新建副本、题数不变', after.files === 1 && after.sameId && after.n === 6, JSON.stringify({ files: after.files, n: after.n }));
  check('B2 分类已在内存刷新为「新三级」', after.mem.every(v => v === '新三级'), after.mem.join(','));
  check('B3 分类已落盘（重新载入仍是新值）', after.diskLeaf.every(v => v === '新三级'), after.diskLeaf.join(','));
  check('B4 三级分类筛选项出现新值', after.leafOpts.some(t => t.indexOf('新三级') >= 0), after.leafOpts.join(' | '));
  check('B5 作答未丢（q0/q1 都在）', after.ans && after.ans1, JSON.stringify({ q0: after.ans, q1: after.ans1 }));
  check('B6 收藏 / 错题 / 心得未丢', after.fav && after.wrong && after.note === '心得原文',
    JSON.stringify({ fav: after.fav, wrong: after.wrong, note: after.note }));
  /* [IMPUI 2026-12-13] 导入结果已从原生 alert 换成 .rs-* 结构化卡片，改读 DOM */
  const impDlgText = await p.evaluate(() => {
    const ov = document.querySelector('.rs-overlay.imp-dialog');
    return ov ? (ov.innerText || '').replace(/\s+/g, ' ') : '';
  });
  check('B7 弹窗如实报告「已就地刷新」',
    impDlgText.indexOf('已就地刷新') >= 0 && impDlgText.indexOf('6 条') >= 0,
    (impDlgText || '(无弹窗)').slice(0, 160));

  // ---------- C. 拿不到 oq 的补丁路径（壳文件 → 从 IDB 读回 → 只改分类）----------
  const before = await p.evaluate(async fid => {
    // 记录 q1 的字段清单 + 进度结构，补丁后必须完全一致（只许分类字段变化）
    const f = await loadQuestionFile('mk', String(fid));
    const q1 = f.questions[1];
    const snap = { keys: Object.keys(q1).sort(), qid: q1._qid, ans: JSON.parse(JSON.stringify(f.answered || {})) };
    releaseZoneBodies('mk');
    return snap;
  }, fid);
  const patchRes = await p.evaluate(async ({ fid, before }) => {
    const shell = db.mk[fid] && db.mk[fid]._bodyReleased === true;
    // 构造「拿不到 oq」的作业：位置 1 上确实是同一道题（cx1）
    const res = await patchImportedCategories('mk', [{
      fid: String(fid), oi: 1, key: 'icx1',
      q: { leafCategory: '补丁三级', subCategory: '补丁二级', bigCategory: '判断推理' }
    }]);
    const f = await loadQuestionFile('mk', String(fid));
    const q1 = f.questions[1];
    return {
      wasShell: shell, res,
      leaf: q1.leafCategory, sub: q1.subCategory,
      keysSame: JSON.stringify(Object.keys(q1).sort()) === JSON.stringify(before.keys),
      qidSame: q1._qid === before.qid,
      ansSame: JSON.stringify(f.answered || {}) === JSON.stringify(before.ans)
    };
  }, { fid, before });
  check('C1 前置：补丁执行时正文确实是壳', patchRes.wasShell === true, JSON.stringify(patchRes.res));
  check('C2 补丁命中并写入（patched=1、files=1）', patchRes.res.patched === 1 && patchRes.res.files === 1, JSON.stringify(patchRes.res));
  check('C3 分类已被强制更新', patchRes.leaf === '补丁三级' && patchRes.sub === '补丁二级', patchRes.leaf + '/' + patchRes.sub);
  check('C4 题目字段清单未增删（只改分类值）', patchRes.keysSame === true, 'keys changed');
  check('C5 身份指纹与进度结构原样保留', patchRes.qidSame === true && patchRes.ansSame === true,
    JSON.stringify({ qid: patchRes.qidSame, ans: patchRes.ansSame }));

  // ---------- D. 源码级：丢弃分支必须消失 ----------
  const src = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  check('D1 去重循环不再「拿不到 oq 就 return」',
    !/var oq = f\.questions\[h\.oi\]; if\(!oq\) return;/.test(src), '旧丢弃分支仍在');
  check('D2 存在分类补丁入口 patchImportedCategories', /async function patchImportedCategories\(zone, jobs\)/.test(src), '未找到补丁函数');
  check('D3 只覆盖分类字段的白名单存在', /var IMPORT_CATEGORY_FIELDS = \['bigCategory'/.test(src), '未找到白名单');
  check('D4 白名单里没有进度字段', !/IMPORT_CATEGORY_FIELDS = \[[^\]]*(answered|wrongSet|favorites|_qid)/.test(src), '白名单误含进度字段');
  check('D5 addNew 已 async 且有统一兜底', /async function addNew\(mergeInto\)/.test(src) && /function __runAddNew\(mergeInto\)/.test(src), '缺失');

  check('E1 全程无 JS 报错', errs.length === 0, errs.join('|'));
  console.log('\n弹窗记录：\n' + ((await p.evaluate(() => {
    const ov = document.querySelector('.rs-overlay.imp-dialog');
    return ov ? (ov.innerText || '').replace(/\n{2,}/g, ' / ') : '';
  })).slice(0, 400) || '(无)'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
