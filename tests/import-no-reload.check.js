/**
 * E2E：v2 备份导入过程中页面不得刷新/崩溃（iOS jetsam 复现防护）
 *
 * 背景：旧流程把全库正文常驻内存到导入结束，iPhone WKWebView 内存吃紧被系统
 *       杀掉重载页面（用户实测「导入过程中直接刷新」）。
 * 修复：逐区「加载正文 → 建索引 → 立刻释放」，峰值内存从全库降到单区。
 *
 * 断言：
 *  ① 导入全程页面未发生导航/刷新（window 标记存活）
 *  ② 索引阶段每个分区都被 releaseZoneBodies 释放过（逐区释放生效）
 *  ③ 匹配统计正常弹出（与旧流程等量级）
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const HTML = 'file://' + path.resolve(__dirname, '..', 'index.html');
const BACKUP = '/tmp/backup_2026-11-30.json';
const MIRROR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/分类模块_整理版含评论';

const FILES = [
  ['gk', '行测真题/行测真题_政治理论_2933题.json'],
  ['gk', '行测真题/行测真题_常识判断_7198题.json'],
  ['mk', '粉笔模考/粉笔模考_政治理论_7127题.json'],
];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  let reloads = 0;
  page.on('framenavigated', f => { if (f === page.mainFrame()) reloads++; });
  page.on('crash', () => { console.log('✗ 页面崩溃'); process.exitCode = 1; });

  await page.goto(HTML, { timeout: 60_000 });
  await page.waitForFunction(() => typeof importBackupFromObject === 'function', { timeout: 30_000 });
  const baseNav = reloads;

  // 注入题目（模拟用户已导入题库文件）
  for (const [zone, rel] of FILES) {
    const raw = fs.readFileSync(path.join(MIRROR, rel), 'utf8');
    await page.evaluate(({ zone, raw, name }) => {
      const data = JSON.parse(raw);
      const qs = Array.isArray(data) ? data : data.questions;
      const fid = 'e2e_' + name.replace(/[^\w]/g, '_');
      db[zone][fid] = { id: fid, fileName: name, zone, module: 'E2E', uploadTime: Date.now(), size: 0,
        questions: qs, answered: {} };
      index[zone].push({ id: fid, fileName: name, zone, module: 'E2E', uploadTime: Date.now(), size: 0, count: qs.length });
    }, { zone, raw, name: path.basename(rel) });
  }

  // 挂「逐区释放」探针 + 页面存活标记
  await page.evaluate(() => {
    window.__noReload = 'ALIVE';
    window.__relDuringIndex = [];
    const orig = releaseZoneBodies;
    window.releaseZoneBodies = function (z) {
      // 索引阶段的释放发生在 importBackupFromObject 内部；用导入标志区分不了，
      // 干脆记录全部调用，最终判断「每个分区至少被释放 2 次」（1 次索引期 + 1 次收尾）。
      if (typeof z === 'string') window.__relDuringIndex.push(z);
      return orig(z);
    };
  });

  const backupRaw = fs.readFileSync(BACKUP, 'utf8');
  const result = await page.evaluate(async (backupRaw) => {
    const alerts = [];
    window.alert = (m) => alerts.push(String(m));
    window.showConfirm = (msg, cb) => setTimeout(() => { try { cb(); } catch (e) { alerts.push('CB_ERR:' + e.message); } }, 10);
    let importErr = '';
    try {
      await Promise.race([
        importBackupFromObject(JSON.parse(backupRaw)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('IMPORT_TIMEOUT_120S')), 120_000))
      ]);
    } catch (e) { importErr = String((e && e.message) || e); }
    await new Promise(r => setTimeout(r, 1500));
    return {
      importErr,
      alive: window.__noReload,
      releases: (window.__relDuringIndex || []).slice(),
      shellsAfter: ZONE_IDS.map(z => {
        const ids = Object.keys(db[z] || {});
        const shelled = ids.filter(fid => db[z][fid] && db[z][fid]._bodyReleased === true).length;
        return z + ':' + shelled + '/' + ids.length;
      }),
      alerts: alerts.map(a => a.slice(0, 300))
    };
  }, backupRaw);

  console.log('importErr:', result.importErr || '(none)');
  console.log('alive:', result.alive);
  console.log('releases:', JSON.stringify(result.releases));
  console.log('shellsAfter:', result.shellsAfter.join(' '));
  result.alerts.forEach(a => console.log('ALERT:', a.replace(/\n/g, ' ‖ ')));

  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) process.exitCode = 1; };
  check('页面存活标记未被刷新抹掉', result.alive === 'ALIVE', result.alive);
  check('导入全程无额外导航', reloads - baseNav === 0, 'navigated ' + (reloads - baseNav) + ' 次');
  const relCount = {};
  result.releases.forEach(z => relCount[z] = (relCount[z] || 0) + 1);
  const zonesTouched = ['gk', 'mk', 'sy', 'sl', 'zy', 'ms', 'gj'].filter(z => relCount[z]);
  check('索引期每区被释放≥2次（1次索引+1次收尾）', zonesTouched.every(z => relCount[z] >= 2),
    JSON.stringify(relCount));
  const m = result.alerts.join(' ').match(/匹配成功 (\d+) 题，跳过 (\d+) 题/);
  check('匹配统计弹窗正常', !!m, result.alerts.join(' ').slice(0, 120));
  if (m) {
    const matched = Number(m[1]);
    check('匹配量级正常（3 文件子集 ≥300）', matched >= 300, String(matched));
  }
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
