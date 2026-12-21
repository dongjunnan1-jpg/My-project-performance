/**
 * 回归 2026-12-21：申论一键复制（材料+题目）+ 含图题目「整题长图」与文本一起写入剪贴板
 *
 * 用户口径（2026-12-21 确认）：
 *   ① 申论一键复制 = 该题引用的全部材料 + 题目，不带参考答案与解析；
 *   ② 申论/行测里含图片的题：整题渲染成长图 PNG，与纯文本一起写进剪贴板。
 *
 * 断言：
 *   A 申论（含图片材料试卷）：每道题标题都有「复制材料与题目」按钮；
 *     点击后剪贴板同时有 image/png 与 text/plain；文本含【材料1】与【题目】、
 *     不含【参考答案】/【解析】、图片位置为［图片］；长图宽 1600（2 倍）、高度>800。
 *   B 申论（纯文字试卷）：只写 text/plain，无 image/png；文本同样只有材料+题目。
 *   C 行测含图题（资料分析材料图、图形推理题干图）：剪贴板含 image/png + text/plain，
 *     文本里的选项不再出现 <p>/<img> 原始标签；长图有效。
 *   D 行测只有公式小图（flag=tex）的题：仍只写 text/plain，不生成无意义长图。
 *   E 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/copy-essay-and-longimage-20261221.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const KU = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildEssayFixture(file, wantImg) {
  const fp = path.join(KU, '申论总库', file);
  if (!fs.existsSync(fp)) return null;
  const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
  const paper = (data.papers || []).find(p => {
    if (!Array.isArray(p.fullData) || p.fullData.length < 1 || !(p.materials || []).length) return false;
    const hasImg = (p.materials || []).some(m => /<img\b/i.test(String(m.content || '')));
    return wantImg ? hasImg : !hasImg;
  });
  if (!paper) return null;
  const out = path.join(os.tmpdir(), wantImg ? '申论_含图材料_1卷.json' : '申论_纯文字_1卷.json');
  fs.writeFileSync(out, JSON.stringify({ meta: data.meta, papers: [paper] }));
  return { file: out, name: paper.paperName, hasImg: wantImg };
}

function buildGkFixture() {
  const jf = path.join(KU, '行测总库', '判断推理_14254题.json');
  const df = path.join(KU, '行测总库', '资料分析_6410题.json');
  if (!fs.existsSync(jf) || !fs.existsSync(df)) return null;
  const jud = JSON.parse(fs.readFileSync(jf, 'utf8')).questions || [];
  const dat = JSON.parse(fs.readFileSync(df, 'utf8')).questions || [];
  const optsOf = q => {
    if (q.accessories && q.accessories.length) {
      const a = q.accessories[0];
      const o = a.options || a.choices || a.answers || [];
      if (Array.isArray(o) && o.length) return o;
    }
    return q.options || [];
  };
  const picks = [];
  picks.push(dat.find(q => q.material && /<img\b/i.test(String(q.material.content || ''))));
  picks.push(jud.find(q => /<img\b/i.test(String(q.content || ''))));
  picks.push(jud.find(q => {
    const opts = optsOf(q);
    const hasTex = opts.some(o => /<img\b[^>]*flag=["']tex["']/i.test(String(typeof o === 'object' ? (o.text || o.content || '') : o)));
    const hasFig = /<img\b(?![^>]*flag=["']tex["'])/i.test(String(q.content || '')) ||
      /<img\b(?![^>]*flag=["']tex["'])/i.test(String(q.material ? q.material.content || '' : '')) ||
      /<img\b(?![^>]*flag=["']tex["'])/i.test(String(q.solution || '')) ||
      opts.some(o => /<img\b(?![^>]*flag=["']tex["'])/i.test(String(typeof o === 'object' ? (o.text || o.content || '') : o)));
    return hasTex && !hasFig;
  }));
  if (picks.some(p => !p)) return null;
  const out = picks.map(q => {
    const c = JSON.parse(JSON.stringify(q));
    c._zone = 'gk';
    if (!c.bigCategory) c.bigCategory = '资料分析';
    return c;
  });
  const f = path.join(os.tmpdir(), '行测_复制长图回归.json');
  fs.writeFileSync(f, JSON.stringify({ name: '复制长图回归', questionCount: out.length, questions: out }));
  return f;
}

async function importFile(p, file, zone, waitFn) {
  await p.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 100; i++) {
    await sleep(350);
    if (await p.evaluate(waitFn)) break;
  }
  await p.evaluate(z => switchZone(z), zone);
  await sleep(1200);
}

const readClip = p => p.evaluate(async () => {
  const items = await navigator.clipboard.read();
  const out = { types: Array.from(new Set(items.flatMap(it => Array.from(it.types)))).sort().join(','), text: '', pngSize: 0, pngW: 0, pngH: 0 };
  for (const it of items) {
    if (it.types.includes('text/plain')) out.text = await (await it.getType('text/plain')).text();
    if (it.types.includes('image/png')) {
      const blob = await it.getType('image/png');
      out.pngSize = blob.size;
      try {
        const bmp = await createImageBitmap(blob);
        out.pngW = bmp.width; out.pngH = bmp.height;
      } catch (e) { out.pngW = -1; }
    }
  }
  return out;
});

const clearClip = p => p.evaluate(async () => { try { await navigator.clipboard.writeText('__EMPTY__'); } catch (e) {} });
const clickCopy = async (p, loc) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); await loc.click({ force: true }); };

(async () => {
  const fxImg = buildEssayFixture('申论_2015及以前_183卷.json', true);
  const fxTxt = buildEssayFixture('申论_2026_32卷.json', false);
  const fxGk = buildGkFixture();
  if (!fxImg || !fxTxt || !fxGk) {
    console.error('题库文件缺失，无法构造夹具：', JSON.stringify({ fxImg: !!fxImg, fxTxt: !!fxTxt, fxGk: !!fxGk }));
    process.exit(2);
  }
  console.log('申论含图卷：' + fxImg.name + '\n申论纯文字卷：' + fxTxt.name);
  const b = await chromium.launch({ channel: 'chrome' });
  const errs = [];

  /* ============ A 申论含图片材料 ============ */
  {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('[sl-img] ' + e.message));
    await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
    await importFile(p, fxImg.file, 'sl', () => typeof getZoneQuestions === 'function' && getZoneQuestions('sl', '__all__').length > 0);
    await p.evaluate(() => { try { essaySetView('list'); } catch (e) {} }); await sleep(1600);
    await p.evaluate(() => { document.querySelectorAll('details.essay-paper-group').forEach(d => { d.open = true; }); document.querySelectorAll('details.essay-row').forEach(r => { r.open = true; }); }); await sleep(400);
    const info = await p.evaluate(() => ({
      articles: document.querySelectorAll('#content .essay-paper').length,
      buttons: document.querySelectorAll('#content .essay-paper .q-copy-btn').length,
      titles: Array.from(document.querySelectorAll('#content .essay-paper .q-copy-btn')).map(x => x.title),
      outside: Array.from(document.querySelectorAll('#content .q-copy-btn')).filter(x => !x.closest('.essay-paper')).length
    }));
    check('A1 申论列表视图：每道题都有复制按钮且标题为「复制材料与题目」',
      info.articles > 0 && info.buttons === info.articles && info.outside === 0 && info.titles.every(t => t === '复制材料与题目'),
      JSON.stringify(info));
    await clearClip(p);
    await clickCopy(p, p.locator('#content .essay-paper .q-copy-btn').first());
    await sleep(3500);
    const clip = await readClip(p);
    const text = clip.text;
    const hasAns = /(^|\n)【(参考答案|解析)】/.test(text);
    check('A2 剪贴板同时含 image/png 与 text/plain', clip.types.includes('image/png') && clip.types.includes('text/plain'), clip.types);
    check('A3 文本从【材料1】开始、含【题目】、不含参考答案/解析、图片为［图片］占位',
      /^【材料1】/.test(text) && text.includes('【题目】') && !hasAns && (text.match(/［图片］/g) || []).length >= 1 &&
      !/<img/i.test(text) && !/<p>/i.test(text),
      JSON.stringify({ head: text.slice(0, 24), len: text.length, pic: (text.match(/［图片］/g) || []).length, hasAns }));
    check('A4 长图有效：宽 1600（2 倍清晰度）、高度 > 800、体积 > 50KB',
      clip.pngW === 1600 && clip.pngH > 800 && clip.pngSize > 50000,
      JSON.stringify({ w: clip.pngW, h: clip.pngH, size: clip.pngSize }));
    await ctx.close();
  }

  /* ============ B 申论纯文字 ============ */
  {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('[sl-txt] ' + e.message));
    await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
    await importFile(p, fxTxt.file, 'sl', () => typeof getZoneQuestions === 'function' && getZoneQuestions('sl', '__all__').length > 0);
    await p.evaluate(() => { try { essaySetView('list'); } catch (e) {} }); await sleep(1600);
    await p.evaluate(() => { document.querySelectorAll('details.essay-paper-group').forEach(d => { d.open = true; }); document.querySelectorAll('details.essay-row').forEach(r => { r.open = true; }); }); await sleep(400);
    await clearClip(p);
    await clickCopy(p, p.locator('#content .essay-paper .q-copy-btn').first());
    await sleep(1800);
    const clip = await readClip(p);
    check('B1 纯文字申论：只写 text/plain（不生成图片）', clip.types === 'text/plain' && clip.pngSize === 0, clip.types);
    check('B2 纯文字申论：文本含【材料1】与【题目】，不含参考答案/解析与原始 HTML',
      /^【材料1】/.test(clip.text) && clip.text.includes('【题目】') &&
      !/(^|\n)【(参考答案|解析)】/.test(clip.text) && !/<img/i.test(clip.text) && !/<p>/i.test(clip.text),
      JSON.stringify({ head: clip.text.slice(0, 24), len: clip.text.length }));
    await ctx.close();
  }

  /* ============ C/D 行测含图题与只有公式图的题 ============ */
  {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('[gk] ' + e.message));
    await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
    await importFile(p, fxGk, 'gk', () => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 3);
    await sleep(800);
    const n = await p.locator('#content .q-copy-btn').count();
    const results = [];
    for (let i = 0; i < n; i++) {
      await clearClip(p);
      await clickCopy(p, p.locator('#content .q-copy-btn').nth(i));
      await sleep(i === 0 ? 2800 : 2200);
      const c = await readClip(p);
      results.push({ text: c.text, types: c.types, pngW: c.pngW, pngH: c.pngH, pngSize: c.pngSize });
    }
    const data = results.find(r => r.text.includes('普通高等教育招生规模扩大了'));
    const jud = results.find(r => r.text.includes('从所给四个选项中'));
    const tex = results.find(r => r.text.includes('太空垃圾，即空间碎片'));
    check('C1 资料分析（材料含图表）：同时写入 image/png + text/plain，文本保留【材料】与［图片］且无原始标签',
      !!data && data.types.includes('image/png') && data.types.includes('text/plain') &&
      data.text.includes('【材料】') && data.text.includes('［图片］') && !/<img/i.test(data.text) && !/<p>/i.test(data.text),
      data ? JSON.stringify({ types: data.types, png: [data.pngW, data.pngH, data.pngSize] }) : 'not found');
    check('C2 资料分析长图有效（宽 1600，高 > 500）', !!data && data.pngW === 1600 && data.pngH > 500 && data.pngSize > 20000,
      data ? JSON.stringify({ w: data.pngW, h: data.pngH, size: data.pngSize }) : '');
    check('C3 图形推理（题干含图）：同时写入 image/png + text/plain，文本选项干净（A. A 等）',
      !!jud && jud.types.includes('image/png') && jud.types.includes('text/plain') &&
      jud.text.includes('［图片］') && /A\. A\s*\nB\. B/.test(jud.text) && !/<img/i.test(jud.text),
      jud ? JSON.stringify({ types: jud.types, png: [jud.pngW, jud.pngH, jud.pngSize], head: jud.text.slice(0, 60) }) : 'not found');
    check('D 只有公式小图（flag=tex）的题：只写 text/plain，不生成整题长图；选项不再出现 <p>/<img> 原始标签',
      !!tex && tex.types === 'text/plain' && tex.pngSize === 0 && !/<p>/i.test(tex.text) && !/<img/i.test(tex.text) &&
      tex.text.includes('C. 银河系最年轻的超新星') && tex.text.includes('［图片］'),
      tex ? JSON.stringify({ types: tex.types, png: tex.pngSize, head: tex.text.slice(0, 80) }) : 'not found');
    await ctx.close();
  }

  check('E 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  process.exit(fails ? 1 : 0);
})();
