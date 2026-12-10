/**
 * E2E：真实备份 + 真实镜像题源 → v2 备份导入恢复率
 * 场景：用户「文件在但进度没恢复」。用当前镜像题源（含评论版）当库内文件，
 *       导入用户 2026-11-30 的真实做题备份，统计匹配成功数。
 * 预期：约 1843/1897（行政执法卷与公基文件不在镜像内，会跳过 ~54 题）。
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');

const HTML = 'file://' + path.resolve(__dirname, '..', 'index.html');
// 备份样本放在 /tmp 里（会被系统清理）⇒ 允许用 BACKUP_JSON 指定；缺失时明确 SKIP 而不是 FAIL，
//   否则「样本没了」会被误读成「恢复功能坏了」。
const BACKUP = process.env.BACKUP_JSON || '/tmp/backup_2026-11-30.json';
const MIRROR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/分类模块_整理版含评论';

// 文件名里的题数会随题库更新变动（政治理论 2933 → 2978）⇒ 用「前缀」定位真实文件，
//   否则测试会因为纯命名变化直接 ENOENT，误报成代码问题。
function resolveMirror(rel){
  const dir = path.join(MIRROR, path.dirname(rel));
  const stem = path.basename(rel).replace(/_\d+题\.json$/, '');
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir).filter(f => f.startsWith(stem) && f.endsWith('.json')).sort().pop();
  return hit ? path.join(path.dirname(rel), hit) : null;
}

const FILES = [
  ['gk', '行测真题/行测真题_政治理论_2933题.json'],
  ['gk', '行测真题/行测真题_言语理解_片1_9472题.json'],
  ['gk', '行测真题/行测真题_言语理解_片2_3270题.json'],
  ['gk', '行测真题/行测真题_常识判断_7198题.json'],
  ['gk', '行测真题/行测真题_数量关系_6334题.json'],
  ['gk', '行测真题/行测真题_判断推理_片1_10033题.json'],
  ['gk', '行测真题/行测真题_判断推理_片2_5177题.json'],
  ['gk', '行测真题/行测真题_资料分析_7354题.json'],
  ['mk', '粉笔模考/粉笔模考_政治理论_7127题.json'],
  ['mk', '粉笔模考/粉笔模考_判断推理_19446题.json'],
];

(async () => {
  if (!fs.existsSync(BACKUP)) {
    console.log('SKIP: 找不到备份样本 ' + BACKUP + '（属外部数据，非代码问题）。');
    console.log('      需要跑这个场景时：BACKUP_JSON=/path/to/backup.json node tests/real-backup-restore.check.js');
    process.exit(0);
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(HTML, { timeout: 60_000 });
  await page.waitForFunction(() => typeof importBackupFromObject === 'function', { timeout: 30_000 });

  // 把真实题目注入 db（模拟用户已导入题库文件）
  for (const [zone, rel] of FILES) {
    const resolved = resolveMirror(rel) || rel;
    const raw = fs.readFileSync(path.join(MIRROR, resolved), 'utf8');
    await page.evaluate(({ zone, raw, name }) => {
      const data = JSON.parse(raw);
      const qs = Array.isArray(data) ? data : data.questions;
      const fid = 'e2e_' + name.replace(/[^\w]/g, '_');
      db[zone][fid] = { id: fid, fileName: name, zone, module: 'E2E', uploadTime: Date.now(), size: 0,
        questions: qs, answered: {} };
      index[zone].push({ id: fid, fileName: name, zone, module: 'E2E', uploadTime: Date.now(), size: 0, count: qs.length });
    }, { zone, raw, name: path.basename(rel) });
    console.log('[inject]', zone, rel);
  }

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
    return { importErr, alerts: alerts.map(a => a.slice(0, 300)) };
  }, backupRaw);

  console.log('importErr:', result.importErr || '(none)');
  result.alerts.forEach(a => console.log('ALERT:', a.replace(/\n/g, ' ‖ ')));
  const joined = result.alerts.join(' ');
  const m = joined.match(/匹配成功 (\d+) 题，跳过 (\d+) 题/);
  if (m) {
    const matched = Number(m[1]);
    console.log('matched =', matched, '/ 1897');
    console.log(matched >= 1800 ? 'PASS（与离线模拟 1843 一致量级）' : 'FAIL（匹配率异常低）');
    if (matched < 1800) process.exitCode = 1;
  } else {
    console.log('未拿到匹配统计弹窗');
    process.exitCode = 1;
  }
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  if (jsErrs.length) { console.log('JS errors:', jsErrs.slice(0, 3)); process.exitCode = 1; }
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
