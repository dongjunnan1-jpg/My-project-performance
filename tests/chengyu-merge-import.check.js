// 成语小助手「合并导入」回归：老库不动 + 重复就地刷新释义 + 新词追加 + 背诵进度保留
// 运行：NODE_PATH=<playwright> node tests/chengyu-merge-import.check.js
const { chromium } = require('playwright');
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + ' — ' + (d || '')); } };

const v1 = [
  { '成语': '测试甲', '释义': '甲一版', '大类': '测试组', '小类': 'x1' },
  { '成语': '测试乙', '释义': '乙一版', '大类': '测试组', '小类': 'x2' },
  { '成语': '测试丙', '释义': '丙一版', '大类': '测试组', '小类': 'x3' },
];
const v2 = [
  { '成语': '测试乙', '释义': '乙二版（更新）', '大类': '测试组', '小类': 'x2b' },
  { '成语': '测试丁', '释义': '丁新增', '大类': '新增组', '小类': 'x4' },
  { '成语': '测试戊', '释义': '戊新增', '大类': '新增组', '小类': 'x5' },
];

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.accept(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);

  // 打开成语小助手
  await p.evaluate(() => openToolFullscreen('chengyu'));
  await sleep(800);
  check('首次打开显示导入面板', await p.evaluate(() => !!document.getElementById('chengyuFile')));

  // 第一次导入 v1
  const f1 = path.join(os.tmpdir(), 'cy_v1.json');
  fs.writeFileSync(f1, JSON.stringify(v1));
  await p.setInputFiles('#chengyuFile', [f1]);
  await sleep(800);
  const s1 = await p.evaluate(() => chengyuGetState().data.map(x => x.word));
  check('v1 导入 3 条', s1.length === 3 && s1.join(',') === '测试甲,测试乙,测试丙', JSON.stringify(s1));

  // 标记「测试甲」已掌握（模拟背诵进度）
  await p.evaluate(() => { chengyuGetState().mastered[chengyuGetState().data[0].id] = true; });

  // 第二次导入 v2（合并：乙刷新释义、丁/戊追加）
  await p.evaluate((v2) => {
    const f = new File([JSON.stringify(v2)], 'v2.json', { type: 'application/json' });
    chengyuReadFile(f);
  }, v2);
  await sleep(1000);
  const s2 = await p.evaluate(() => ({
    words: chengyuGetState().data.map(x => x.word),
    yi: chengyuGetState().data.find(x => x.word === '测试乙'),
    persisted: null,
  }));
  check('合并后共 5 条（老 3 + 新 2）', s2.words.length === 5, JSON.stringify(s2.words));
  check('老词顺序未动', s2.words.slice(0, 3).join(',') === '测试甲,测试乙,测试丙', JSON.stringify(s2.words));
  check('重复词释义已就地刷新', s2.yi && s2.yi.meaning.indexOf('乙二版') === 0, JSON.stringify(s2.yi));
  check('新增词在小类可搜到', await p.evaluate(() => !!chengyuGetState().data.find(x => x.word === '测试丁' && x.minor === 'x4')));

  // 背诵进度保留（id 键为 位置_词，老词位置未变）
  const masteredKept = await p.evaluate(() => {
    const m = chengyuGetState().mastered;
    const kept = Object.keys(m).some(k => k.endsWith('_测试甲'));
    return { kept, raw: JSON.stringify(m) };
  });
  check('「测试甲」的已掌握进度保留', masteredKept.kept, masteredKept.raw);

  // 持久化验证：idb 里也是 5 条
  await sleep(300);
  const idbCount = await p.evaluate(() => idbGet('chengyu_data').then(d => (d || []).length));
  check('IndexedDB 持久化 5 条', idbCount === 5, String(idbCount));

  check('无 JS 报错', errs.length === 0, errs.join('|'));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
