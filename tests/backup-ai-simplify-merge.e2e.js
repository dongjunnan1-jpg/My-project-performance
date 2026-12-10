/**
 * 端到端：小库备份 → 导入大库（两库同题、都已作答、都有 AI 简化解析）
 * 目的：确认导入到底是「覆盖」还是「保留目标」。
 *
 * 场景：
 *   A 库（小）：1 题，作答 B，AI 简化解析文本 = NEW_SMALL_SIMPLIFY
 *   B 库（大）：同题（同 qid），作答 C，AI 简化解析文本 = OLD_BIG_SIMPLIFY
 *   把 A 的备份导入 B，逐项看谁赢。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/backup-ai-simplify-merge.e2e.js
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SMALL = '/tmp/one_q_hlj35.json';
const BIG = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/言语理解_10622题.json';
const NEW_TEXT = 'NEW_SMALL_SIMPLIFY 小库最新解析';
const OLD_TEXT = 'OLD_BIG_SIMPLIFY 大库原有解析';

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  page.on('dialog', async d => { dialogs.push(d.message()); try { await d.dismiss(); } catch (e) {} });
  await page.goto(APP, { timeout: 60000 });
  await page.waitForFunction(() => typeof importBackupFromObject === 'function', { timeout: 30000 });
  return { page, errors, dialogs, ctx };
}

(async () => {
  if (!fs.existsSync(SMALL)) throw new Error('缺少小库夹具：' + SMALL);
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });

  // ---------- A 库：小库 ----------
  console.log('\n【A】小库：作答 + 新简化解析 → 导出备份');
  const A = await newPage(browser);
  await A.page.setInputFiles('#fileInput', SMALL);
  await A.page.waitForTimeout(4000);
  const infoA = await A.page.evaluate(async ({ NEW_TEXT }) => {
    const zone = 'gk';
    const fileId = Object.keys(db[zone])[0];
    const f = db[zone][fileId];
    const key = 'f' + fileId + '_q0';
    const qid = f.questions[0]._qid || generateQuestionId(f.questions[0]);
    f.answered[key] = 'B';
    await saveFile(zone, fileId);
    await saveAIHistoryMessage(key, {
      role: 'assistant', type: 'simplify', content: NEW_TEXT, at: Date.now(),
      qid, questionContent: f.questions[0].content || '', questionOptions: getOptions(f.questions[0]),
      identityKey: questionIdentityKey(f.questions[0]), questionKey: key
    });
    // 导出：截获 downloadJSON，拿到真实备份对象
    window.__cap = null;
    const orig = window.downloadJSON;
    const origConfirm = window.showConfirm;
    window.downloadJSON = function (obj) { window.__cap = obj; return true; };
    // 导出核心会弹确认框，这里让回调立即执行，避免卡在弹窗上
    window.showConfirm = function (msg, cb) { cb(); };
    await exportBackupCore([zone]);
    window.downloadJSON = orig;
    window.showConfirm = origConfirm;
    const cap = window.__cap;
    const chatKeys = cap && cap.chatHistory ? Object.keys(cap.chatHistory) : [];
    const simplifyCount = chatKeys.reduce((n, k) => n + cap.chatHistory[k].filter(m => m.type === 'simplify').length, 0);
    return { key, qid, answered: f.answered[key], chatKeys, simplifyCount, backupOk: !!cap };
  }, { NEW_TEXT });
  check('A1 备份已生成', infoA.backupOk);
  check('A2 备份 chatHistory 含该题且带 simplify', infoA.simplifyCount >= 1, 'chatKeys=' + infoA.chatKeys.length + ', simplify=' + infoA.simplifyCount);
  console.log('    小库 qid=' + infoA.qid);

  // ---------- B 库：大库 ----------
  console.log('\n【B】大库：同题已有作答 C 与旧简化解析');
  const B = await newPage(browser);
  await B.page.setInputFiles('#fileInput', BIG);
  await B.page.waitForTimeout(9000);
  const infoB = await B.page.evaluate(async ({ qid, OLD_TEXT }) => {
    // 按 qid 找到该题在当前库里的位置键
    let hit = null;
    for (const z of ['gk', 'mk', 'gj', 'sy', 'sl', 'zy', 'ms']) {
      for (const fileId of Object.keys(db[z] || {})) {
        const f = db[z][fileId];
        if (!f || !Array.isArray(f.questions)) continue;
        for (let qi = 0; qi < f.questions.length; qi++) {
          const q = f.questions[qi];
          if (!q) continue;
          if ((q._qid || generateQuestionId(q)) === qid) { hit = { z, fileId, qi, key: 'f' + fileId + '_q' + qi }; break; }
        }
        if (hit) break;
      }
      if (hit) break;
    }
    if (!hit) return { found: false };
    const f = db[hit.z][hit.fileId];
    f.answered[hit.key] = 'C';
    await saveFile(hit.z, hit.fileId);
    await saveAIHistoryMessage(hit.key, {
      role: 'assistant', type: 'simplify', content: OLD_TEXT, at: Date.now() - 86400000,
      qid, questionContent: f.questions[hit.qi].content || '', questionOptions: getOptions(f.questions[hit.qi]),
      identityKey: questionIdentityKey(f.questions[hit.qi]), questionKey: hit.key
    });
    window.__oldKey = hit.key;
    return { found: true, ...hit, answered: f.answered[hit.key] };
  }, { qid: infoA.qid, OLD_TEXT });
  check('B1 大库中按 qid 命中同一题', infoB.found, infoB.found ? infoB.z + '/' + infoB.fileId + ' qi=' + infoB.qi : '未命中');
  check('B2 大库该题原作答=C', infoB.answered === 'C', String(infoB.answered));

  // ---------- 导入 ----------
  console.log('\n【C】把小库备份导入大库');
  const backup = await A.page.evaluate(() => window.__cap);
  // 重新把备份对象传回 B（用文本传，避免跨 context 引用）
  const backupText = JSON.stringify(backup);
  const after = await B.page.evaluate(async ({ backupText }) => {
    const mZoneOf = () => 'gk';
    const mFileOf = (k) => k.slice(1, k.indexOf('_q'));
    const data = JSON.parse(backupText);
    await importBackupFromObject(data);
    await new Promise(r => setTimeout(r, 1500));
    const key = window.__oldKey;
    // 找到当前 key 所属文件
    let f = null;
    for (const z of ['gk', 'mk', 'gj', 'sy', 'sl', 'zy', 'ms']) {
      for (const fileId of Object.keys(db[z] || {})) {
        if ((db[z][fileId].questions || []).some((q, i) => 'f' + fileId + '_q' + i === key)) {
          if (db[z][fileId].answered && key in db[z][fileId].answered) f = db[z][fileId];
        }
      }
    }
    let persisted = null;
    for (const z of ['gk', 'mk', 'gj', 'sy', 'sl', 'zy', 'ms']) {
      for (const fileId of Object.keys(db[z] || {})) {
        const st = await loadQuestionState(z, fileId);
        if (st && key in st) persisted = st[key];
      }
    }
    const hist = await getAIHistory(key);
    const simplifies = hist.filter(m => m.type === 'simplify').map(m => String(m.content || '').slice(0, 30));
    return {
      answered: f ? f.answered[key] : null,
      persisted,
      simplifies,
      simplifyCount: simplifies.length
    };
  }, { backupText });
  check('C1 作答记录被小库覆盖（B）', after.answered === 'B', 'now=' + after.answered);
  check('C2 简化解析被小库更新的那条覆盖', after.simplifies.some(s => s.indexOf('NEW_SMALL_SIMPLIFY') === 0), JSON.stringify(after.simplifies));
  check('C3 未出现两条简化解析', after.simplifyCount === 1, 'count=' + after.simplifyCount);
  check('C0 导入后刷新仍保留（写进 state）', after.persisted === 'B', 'state=' + after.persisted);

  console.log('\n    导入结果弹窗：' + JSON.stringify(B.dialogs.slice(-1)));
  console.log('\n【D】无 JS 报错');
  check('D1 A 库无 pageerror', A.errors.length === 0, A.errors.slice(0, 2).join(' | '));
  check('D2 B 库无 pageerror', B.errors.length === 0, B.errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + (fails ? `❌ 失败 ${fails} 项` : '✅ 全部通过'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
