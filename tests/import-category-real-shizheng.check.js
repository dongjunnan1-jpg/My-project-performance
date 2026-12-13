#!/usr/bin/env node
/**
 * 真实文件复现：粉笔模考_时政_合集 · 三级分类改动后同名覆盖
 *
 * 用户原话（2026-12-13）：
 *   「本地题库里有一个时政模拟题合集，我最近改了一下它的第三级分类；
 *     从旧分类再变成新分类，它是否会用最新的分类？」
 *
 * 场景建模（用真实文件，不造题）：
 *   A. 先把 919 题的 leafCategory 统一改成「时政模拟题」（= 改动前的旧状态），
 *      以「粉笔模考_时政_合集.json」为文件名导入模考分区；
 *   B. 写入真实进度：作答 2 题 + 收藏 1 题 + 错题 1 题 + 心得 1 条；
 *   C. releaseZoneBodies('mk') 把正文压成轻量壳（大分区真实运行态）；
 *   D. 用**原始文件**（每月分类：2026年10月时政模拟题 等）同名再传一次；
 *   E. 断言：仍是同一个文件 id、内存与磁盘都是新分类、三级分类下拉出现月份项、
 *           四项进度一条不少、结构化弹窗报「已就地刷新 919 条」。
 *
 * 依赖外部真实题库（2.4MB，919 题）。文件缺失时 SKIP，不判 FAIL。
 * 运行：NODE_PATH=<playwright> node tests/import-category-real-shizheng.check.js
 * 可用 SHIZHENG_JSON 覆盖路径。约 3–4 分钟（两次 919 题导入）。
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const DEF = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/粉笔模考/粉笔模考_时政_合集.json';
const SRC = process.env.SHIZHENG_JSON || DEF;
const OLD_LEAF = '时政模拟题';       // 改动前的旧三级分类（统一值）
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (detail ? '  →  ' + detail : '')); }
}
const top = (m, n = 4) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);

(async () => {
  if (!fs.existsSync(SRC)) {
    console.log('SKIP: 找不到真实样本 ' + SRC + '（属外部数据，非代码问题）。');
    process.exit(0);
  }
  const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const realQs = raw.questions;
  const N = realQs.length;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sz-cat-'));
  const fx = path.join(tmp, '粉笔模考_时政_合集.json');

  // A. 旧状态
  const old = JSON.parse(JSON.stringify(raw));
  old.questions.forEach(q => { q.leafCategory = OLD_LEAF; });
  fs.writeFileSync(fx, JSON.stringify(old));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1600);
  await p.selectOption('#zoneSelect', 'mk');

  const snap = () => p.evaluate(() => {
    const fid = index.mk && index.mk[0] && index.mk[0].id;
    if (!fid) return null;
    const f = db.mk[fid];
    const mem = Array.isArray(f.questions) ? f.questions : [];
    const c = {};
    mem.forEach(q => { const v = q && q.leafCategory; c[v] = (c[v] || 0) + 1; });
    return {
      fid, files: index.mk.length, shell: f._bodyReleased === true,
      hasQ: Array.isArray(f.questions),
      /* 注意：top() 是 Node 侧函数，page.evaluate 里取不到，必须就地排序 */
      memLeaf: Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4),
      leafOpts: [...document.querySelectorAll('#leafTypeFilter option')].map(o => o.textContent.trim())
    };
  });

  // A. 导入旧分类
  await p.setInputFiles('#fileInput', [fx]);
  let s1 = null;
  for (let i = 0; i < 90; i++) { await sleep(500); s1 = await snap(); if (s1) break; }
  check('A1 旧版导入成功（一个文件）', !!s1 && s1.files === 1, JSON.stringify(s1 && s1.files));
  check('A2 旧版全部落在旧三级分类', !!s1 && s1.memLeaf.length === 1 && s1.memLeaf[0][0] === OLD_LEAF && s1.memLeaf[0][1] === N,
    s1 ? JSON.stringify(s1.memLeaf) : '');
  const fid = s1 && s1.fid;

  // B. 真实进度
  await p.evaluate(async fid => {
    const k0 = 'f' + fid + '_q0', k7 = 'f' + fid + '_q7';
    await saveQuestionStates('mk', String(fid), { [k0]: { choice: 1 }, [k7]: { choice: 2 } });
    favorites['mk'] = favorites['mk'] || {}; favorites['mk'][k0] = true; saveFav();
    wrongSet['mk'] = wrongSet['mk'] || {}; wrongSet['mk'][k7] = true; saveWrong();
    try { saveNote(k0, '时政心得原文'); } catch (e) {}
  }, fid);

  // C. 释放正文为壳
  await p.evaluate(() => releaseZoneBodies('mk'));
  const sh = await p.evaluate(fid => ({ shell: db.mk[fid]._bodyReleased === true, hasQ: Array.isArray(db.mk[fid].questions) }), fid);
  check('C1 正文已释放为轻量壳', sh.shell === true && sh.hasQ === false, JSON.stringify(sh));

  // D. 新分类同名覆盖
  fs.writeFileSync(fx, JSON.stringify(raw));
  await p.setInputFiles('#fileInput', [fx]);
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    const ok = await p.evaluate(fid => Array.isArray(db.mk[fid].questions) &&
      db.mk[fid].questions.some(q => q && q.leafCategory && q.leafCategory.indexOf('月时政模拟题') > 0), fid);
    if (ok) break;
  }
  await sleep(2500);

  const s3 = await snap();
  const info = await p.evaluate(async fid => {
    const f = db.mk[fid];
    const disk = await loadQuestionFile('mk', String(fid));
    const c = {};
    (disk.questions || []).forEach(q => { const v = q && q.leafCategory; c[v] = (c[v] || 0) + 1; });
    return {
      diskLeaf: Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4),
      ans0: !!(f.answered && f.answered['f' + fid + '_q0']),
      ans7: !!(f.answered && f.answered['f' + fid + '_q7']),
      fav: !!(favorites.mk && favorites.mk['f' + fid + '_q0']),
      wrong: !!(wrongSet.mk && wrongSet.mk['f' + fid + '_q7']),
      note: (typeof essayNotesCache !== 'undefined' && essayNotesCache && essayNotesCache['f' + fid + '_q0']) || null
    };
  }, fid);

  // E. 断言
  check('E1 没有新建文件（仍是同一个 id）', s3.files === 1 && s3.fid === fid, 'files=' + (s3 && s3.files));
  check('E2 内存题对象已是新分类', s3.memLeaf.length > 1 && s3.memLeaf.every(([v]) => v !== OLD_LEAF) && s3.memLeaf[0][0].indexOf('月时政模拟题') > 0,
    JSON.stringify(s3.memLeaf));
  check('E3 磁盘正文同样已落新分类', info.diskLeaf.length > 1 && info.diskLeaf.every(([v]) => v !== OLD_LEAF),
    JSON.stringify(info.diskLeaf));
  const monthOpts = s3.leafOpts.filter(t => /月时政模拟题/.test(t));
  check('E4 三级分类下拉出现月份项且旧项消失', monthOpts.length >= 10 && !s3.leafOpts.some(t => t.indexOf(OLD_LEAF + ' (') === 0),
    JSON.stringify(s3.leafOpts.slice(0, 4)));
  check('E5 作答 0 / 作答 7 都在', info.ans0 && info.ans7, JSON.stringify({ a0: info.ans0, a7: info.ans7 }));
  check('E6 收藏仍在', info.fav === true, String(info.fav));
  check('E7 错题仍在', info.wrong === true, String(info.wrong));
  check('E8 心得原文未变', info.note === '时政心得原文', String(info.note));
  /* [IMPUI 2026-12-13] 导入结果改读结构化弹窗 DOM（原生 alert 已下线，仅作兜底） */
  const dlgText = await p.evaluate(() => {
    const ov = document.querySelector('.rs-overlay.imp-dialog');
    return ov ? (ov.innerText || '').replace(/\s+/g, ' ') : '';
  });
  check('E9 弹窗如实报「已就地刷新 919 条」',
    dlgText.indexOf('已就地刷新') >= 0 && dlgText.indexOf('919 条') >= 0,
    (dlgText || '(无弹窗)').slice(0, 160));
  check('E10 无页面异常', errs.length === 0, errs.join(' | '));

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed  （样本 ' + N + ' 题）');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
