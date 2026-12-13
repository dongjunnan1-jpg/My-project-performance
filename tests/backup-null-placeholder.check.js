/**
 * 回归：v2 备份导入遇到库内迁移 null 占位不再崩溃
 * 背景：跨文件重复题迁移会在旧文件留 null 占位（保进度键序号）。
 *   v2 备份导入第一步扫全库建 qid 索引时 `if (!q._qid)` 未防 null，
 *   实机报「null is not an object (evaluating 'q._qid')」，备份导入失败。
 * 修复：索引/恢复/落库三处循环全部跳过 null（占位保留，不删）。
 */
const { chromium } = require('playwright');
const path = require('path');

const HTML = 'file://' + path.resolve(__dirname, '..', 'index.html');
const HARD_TIMEOUT_MS = 90_000;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  const logs = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { const t = m.text(); if (logs.length < 60) logs.push(t.slice(0, 200)); });

  console.log('[stage] goto…');
  await page.goto(HTML, { timeout: 60_000 });
  console.log('[stage] loaded');
  await page.waitForFunction(() => typeof importBackupFromObject === 'function' && typeof generateQuestionId === 'function', { timeout: 30_000 });
  console.log('[stage] app ready');

  const result = await Promise.race([
    page.evaluate(() => new Promise(async (resolve) => {
      try {
      const alerts = [];
      window.alert = (m) => alerts.push(String(m));
      /* [2026-12-13] 恢复结果早已改为自绘弹窗 showRestoreResultDialog（alert 仅兜底），
         这里拦下弹窗并把 info 收下来断言，否则「成功提示出现」永远读不到。 */
      const rdialogs = [];
      try{ window.showRestoreResultDialog = function(info){ rdialogs.push(info || {}); return true; }; }catch(e){}
      window.showConfirm = (msg, cb) => setTimeout(() => { try { cb(); } catch (e) { alerts.push('CONFIRM_CB_ERR:' + e.message); } }, 10);

      // 1) 造一个带 null 占位的文件（模拟迁移后的库）
      const q1 = { content: '测试题干甲：下列说法正确的是？', options: ['甲', '乙', '丙', '丁'], answer: 'A', category: '常识判断' };
      const q2 = { content: '测试题干乙：下列说法错误的是？', options: ['甲', '乙', '丙', '丁'], answer: 'B', category: '常识判断' };
      try { q1._qid = generateQuestionId(q1); q2._qid = generateQuestionId(q2); } catch (e) { return resolve({ fail: 'genQid:' + e.message }); }
      const fid = 'testfile1';
      db.mk[fid] = { id: fid, fileName: '测试模考.json', zone: 'mk', module: '常识判断', uploadTime: Date.now(), size: 0,
        questions: [null, q1, null, q2],   // 含迁移 null 占位
        answered: {} };
      index.mk.push({ id: fid, fileName: '测试模考.json', zone: 'mk', module: '常识判断', uploadTime: Date.now(), size: 0, count: 2 });

      // 2) 构造 v2 备份：做题记录指向 q1（数组序号 1）
      const backup = {
        _type: 'helium_quiz_backup_v2', version: 2,
        data: { mk: { [fid]: { questions: [{ qid: q1._qid, answered: 'A' }] } } },
        wrongSet: {}, favorites: {}, attempts: {}, questionNotes: {}, essayNotes: {}, chatHistory: {}, answerTimeMap: {},
        view: null
      };

      // 3) 导入：修复前这里抛「null is not an object (evaluating 'q._qid')」
      let importErr = '';
      try {
        await Promise.race([
          importBackupFromObject(backup),
          new Promise((_, rej) => setTimeout(() => rej(new Error('IMPORT_TIMEOUT_25S')), 25_000))
        ]);
      } catch (e) {
        importErr = String((e && e.message) || e);
      }
      await new Promise(r => setTimeout(r, 1200));

      const f = db.mk[fid];
      // 注：导入收尾会 releaseZoneBodies 把文件转成轻量壳（questions 被收走），
      //   所以这里不能直接读 f.questions / f.answered —— 恢复效果以导入结果 alert 为准。
      const impAlerts = alerts.join('\n|');
      resolve({
        importErr,
        alerts: alerts.map(a => a.slice(0, 200)),
        matched1: /匹配成功 1 题/.test(impAlerts),
        done: /恢复完成/.test(impAlerts),
        rd: rdialogs
      });
      } catch (e) { resolve({ fail: 'EVAL:' + (e && e.message || e) }); }
    })),
    new Promise(res => setTimeout(() => res({ timeout: true }), HARD_TIMEOUT_MS))
  ]);

  const check = (name, ok, detail) => {
    console.log((ok ? '✓' : '✗') + ' ' + name + (ok ? '' : ' → ' + detail));
    if (!ok) process.exitCode = 1;
  };

  if (result.timeout) {
    check('测试总时长', false, '90s 超时；console=' + logs.slice(-6).join(' ‖ '));
  } else if (result.fail) {
    check('执行体内无异常', false, result.fail);
  } else {
    check('导入不再抛 _qid TypeError', !/_qid|not an object/i.test(result.importErr || ''), result.importErr);
    const rd = result.rd || [];
    check('null 占位不再中断导入（恢复弹窗如实报 1 条命中）',
      rd.some(d => Number(d.matched) === 1), JSON.stringify(rd).slice(0, 200));
    check('v2 备份导入完整走完', rd.length > 0, '');
    check('成功提示出现（自绘弹窗 showRestoreResultDialog）', rd.length > 0, JSON.stringify(rd).slice(0, 160));
  }
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无页面 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 3).join('; '));

  await browser.close();
  console.log(process.exitCode ? 'FAIL' : 'PASS');
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
