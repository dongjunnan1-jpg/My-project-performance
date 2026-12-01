/**
 * 端到端：部分导出正确性（B1 2026-12-01）
 * 流程：直接注入 gk 3 题 + mk 2 题（含正文）→ 各做 1 题 →
 *   exportBackupCore(['gk']) / (['gk','mk']) / (['mk']) →
 *   断言备份对象只包含所选分区（data/wrongSet/exportZones/totalAnswered）。
 * mock：showConfirm 立即执行回调、downloadJSON 捕获、alert 收集。
 */
const pw = require('playwright-core');
const APP = 'http://127.0.0.1:18923/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + ' — ' + (d || '')); } };

function mkQ(i) {
  return {
    id: 'pe' + i,
    content: '部分导出测试第' + i + '题：下列说法正确的是？指纹pe-' + i + '。',
    options: ['甲' + i, '乙' + i, '丙' + i, '丁' + i],
    answer: 'A',
    analysis: '解析' + i
  };
}

(async () => {
  const b = await pw.chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction(() => typeof exportBackupCore === 'function', { timeout: 30000 });

  // 注入两个分区的文件（含正文）+ 各做 1 题；__reset 在每个场景前重建文件对象。
  // 原因：releaseZoneBodies 会把文件变壳并移除 questions；真机文件能从 IDB 重拉，
  //       注入文件不在 IDB，必须在场景间手动恢复完整对象（测试夹具限制，非产品问题）。
  await p.evaluate(() => {
    window.__reset = function(){
      function inject(zone, tag, n){
        const fid = 'e2e_' + zone;
        const qs = Array.from({ length: n }, (_, i) => ({
          id: tag + i,
          content: tag + '测试第' + i + '题：下列说法正确的是？指纹' + tag + '-' + i + '。',
          options: ['甲' + i, '乙' + i, '丙' + i, '丁' + i],
          answer: 'A',
          analysis: '解析' + i
        }));
        db[zone][fid] = { id: fid, fileName: tag + '.json', zone, module: 'E2E', uploadTime: Date.now(), size: 0, questions: qs, answered: {} };
        db[zone][fid].answered['f' + fid + '_q0'] = { choice: 1 };
      }
      inject('gk', '行测真题E2E', 3);
      inject('mk', '粉笔模考E2E', 2);
    };
    if (!index.gk.some(m => m.id === 'e2e_gk')) index.gk.push({ id: 'e2e_gk', fileName: '行测真题E2E.json', zone: 'gk', module: 'E2E', uploadTime: Date.now(), size: 0, count: 3 });
    if (!index.mk.some(m => m.id === 'e2e_mk')) index.mk.push({ id: 'e2e_mk', fileName: '粉笔模考E2E.json', zone: 'mk', module: 'E2E', uploadTime: Date.now(), size: 0, count: 2 });
    window.__reset();
    window.__cap = []; window.__alerts = []; window.__confirmMsg = '';
    window.downloadJSON = (data, name) => window.__cap.push({ data, name });
    window.alert = m => window.__alerts.push(String(m));
    window.showConfirm = (msg, cb) => { window.__confirmMsg = msg; setTimeout(() => cb(), 10); };
  });

  // ---- 场景 1：仅导出 gk ----
  await p.evaluate(() => exportBackupCore(['gk']));
  await sleep(1000);
  let s = await p.evaluate(() => ({ cap: window.__cap, alerts: window.__alerts, confirm: window.__confirmMsg || '' }));
  check('仅 gk：确认框文案带范围标签', s.confirm.startsWith('【'), s.confirm.slice(0, 60));
  check('仅 gk：捕获 1 份备份、无「无需备份」告警', s.cap.length === 1 && !s.alerts.some(a => a.includes('无需备份')), JSON.stringify({ cap: s.cap.length, alerts: s.alerts }));
  let bk = s.cap[0] && s.cap[0].data;
  check('仅 gk：exportZones === ["gk"]', bk && JSON.stringify(bk.exportZones) === '["gk"]', JSON.stringify(bk && bk.exportZones));
  check('仅 gk：data 只含 gk 分区', bk && JSON.stringify(Object.keys(bk.data)) === '["gk"]', JSON.stringify(bk && Object.keys(bk.data)));
  check('仅 gk：totalAnswered === 1（mk 做题不进备份）', bk && bk.totalAnswered === 1, String(bk && bk.totalAnswered));
  check('仅 gk：wrongSet 只含 gk 键', bk && JSON.stringify(Object.keys(bk.wrongSet)) === '["gk"]', JSON.stringify(bk && Object.keys(bk.wrongSet)));
  const gkFile = bk && bk.data.gk && Object.values(bk.data.gk)[0];
  check('仅 gk：gk 文件含 1 道做过的题', gkFile && gkFile.questions.length === 1, JSON.stringify(gkFile && gkFile.questions.length));
  check('仅 gk：chatHistory 不含 mk 题键', bk && Object.keys(bk.chatHistory || {}).every(k => !k.startsWith('fe2e_mk')), JSON.stringify(Object.keys(bk && bk.chatHistory || {}).slice(0, 5)));
  check('仅 gk：_type/version 不变（导入兼容）', bk && bk._type === 'helium_quiz_backup_v2' && bk.version === 2);
  check('仅 gk：文件名保持做题备份命名', s.cap[0] && /Turbo-Helium题库_做题备份_\d{4}-\d{2}-\d{2}\.json/.test(s.cap[0].name), s.cap[0] && s.cap[0].name);
  check('仅 gk：成功提示带范围', s.alerts.some(a => a.includes('备份导出成功') && a.includes('范围【')), s.alerts.join(' | '));

  // ---- 场景 2：gk + mk ----
  await p.evaluate(() => { window.__reset(); window.__cap = []; window.__alerts = []; window.__confirmMsg = ''; });
  await p.evaluate(() => exportBackupCore(['gk', 'mk']));
  await sleep(1000);
  s = await p.evaluate(() => ({ cap: window.__cap, alerts: window.__alerts }));
  bk = s.cap[0] && s.cap[0].data;
  check('gk+mk：totalAnswered === 2', bk && bk.totalAnswered === 2, String(bk && bk.totalAnswered));
  check('gk+mk：data 恰含两个分区', bk && JSON.stringify(Object.keys(bk.data).sort()) === '["gk","mk"]', JSON.stringify(bk && Object.keys(bk.data)));
  check('gk+mk：确认框范围标签列出两分区', (await p.evaluate(() => window.__confirmMsg || '')).includes('模考'), '');

  // ---- 场景 3：仅 mk ----
  await p.evaluate(() => { window.__reset(); window.__cap = []; window.__alerts = []; window.__confirmMsg = ''; });
  await p.evaluate(() => exportBackupCore(['mk']));
  await sleep(1000);
  s = await p.evaluate(() => ({ cap: window.__cap, alerts: window.__alerts }));
  bk = s.cap[0] && s.cap[0].data;
  check('仅 mk：totalAnswered === 1 且 data 只含 mk',
    bk && bk.totalAnswered === 1 && JSON.stringify(Object.keys(bk.data)) === '["mk"]',
    JSON.stringify(bk && { t: bk.totalAnswered, k: Object.keys(bk.data) }));

  // ---- 场景 4：全库（7 分区）回归 — 与旧行为等价 ----
  await p.evaluate(() => { window.__reset(); window.__cap = []; window.__alerts = []; window.__confirmMsg = ''; });
  await p.evaluate(() => exportBackupCore(['gk', 'mk', 'sy', 'gj', 'sl', 'zy', 'ms']));
  await sleep(1500);
  s = await p.evaluate(() => ({ cap: window.__cap, alerts: window.__alerts }));
  bk = s.cap[0] && s.cap[0].data;
  check('全库：totalAnswered === 2', bk && bk.totalAnswered === 2, String(bk && bk.totalAnswered));
  check('全库：确认框文案无范围前缀（全库标签）', (await p.evaluate(() => window.__confirmMsg || '')).startsWith('【全库】'), '');

  check('全程无页面 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
