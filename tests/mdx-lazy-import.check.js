/**
 * MDX 词典按需导入回归测试（2026-12-17）
 *
 * 背景：启动期原有一个 js-mdict@1.0.6 外链脚本（该版本在 jsDelivr 实际 404，且同步阻塞首屏）。
 *      改造：移除启动期脚本；导入 .mdx 时才动态 import('mdict-ts@1.0.2/+esm')（浏览器 ESM 版）。
 *      注意 mdict-ts 的 +esm 具名导出 Mdict 为 undefined，构造函数在 default 上；仅支持 MDX 2.0 版。
 *
 * 断言：
 *   A 启动期不请求 mdic 解析库，也未定义 __mdictLibCtor（ensureMdictLib 仅作函数存在）
 *   B 导入 2.0 版 .mdx：触发一次 mdict-ts@1.0.2/+esm 请求，解析出 5 个词条并写入词库，提示新增 5 个
 *   C 同一页面再次导入复用已加载的库（不重复请求 CDN）
 *   D 1.x 版 .mdx：给出「暂不支持 1.x 版 MDX」提示，不写入词库
 *   E 断网（CDN 请求 abort）：给出「MDX 解析库加载失败（需要联网）」提示，词库不变
 *   F 恢复网络后重试导入成功（失败不被模块缓存卡死）
 *   G 刷新页面后词库仍在，且启动期仍不请求 mdict 库
 *   H 全程无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

// 最小 2.0 版 MDX 词典（738 字节，mdict-ts 可解析出 apple/apply/banana/take/take after 5 个词条）
const MINI_MDX_B64 = 'AAABjjwARABpAGMAdABpAG8AbgBhAHIAeQAgAEcAZQBuAGUAcgBhAHQAZQBkAEIAeQBFAG4AZwBpAG4AZQBWAGUAcgBzAGkAbwBuAD0AIgAyAC4AMAAiACAAUgBlAHEAdQBpAHIAZQBkAEUAbgBnAGkAbgBlAFYAZQByAHMAaQBvAG4APQAiADIALgAwACIAIABFAG4AYwByAHkAcAB0AGUAZAA9ACIATgBvACIAIABFAG4AYwBvAGQAaQBuAGcAPQAiAFUAVABGAC0AMQA2ACIAIABGAG8AcgBtAGEAdAA9ACIASAB0AG0AbAAiACAASwBlAHkAQwBhAHMAZQBTAGUAbgBzAGkAdABpAHYAZQA9ACIATgBvACIAIABTAHQAcgBpAHAASwBlAHkAPQAiAFkAZQBzACIAIABTAHQAeQBsAGUAUwBoAGUAZQB0AD0AIgAiACAAVABpAHQAbABlAD0AIgBUAGUAcwB0AEQAaQBjAHQAIgA+ADwALwBEAGkAYwB0AGkAbwBuAGEAcgB5AD4AAAAAAAAAAAAAAAABAAAAAAAAAAUAAAAAAAAAPgAAAAAAAAA2AAAAAAAAAD8AAAAAAgAAAAAAAAB4nGNgAANWBtZEhgIgzGFIBfG5ShgSGbKBbAUgncZQAmQVMcCBPZTOAwDYvQarAgAAAAAAAAB4nGNggIBEhgIgzGFIZYADNZhYJUIsKAmoMg+K4aCqBMjLRta7ACaiAKTTGEqArCKgMACq/g2oAAAAAAAAAAEAAAAAAAAABQAAAAAAAAAQAAAAAAAAAHsAAAAAAAAAewAAAAAAAADQAgAAAAAAAAB4nLNhSGKwY0hkKADCHIZUBhsGfbCIAkMegx6Q/Nk0J50BKIqsqhJJVRlYlXHp927p/1PiNEphapOAqvOgGN3MmTM9W2HqSoDy2Sj2Qkz8nyT9/1owuioFIJ0G5KUyFCHpOB/A8b9+akc/538GBgDIISuH';

function makeMdxFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdx-check-'));
  const buf = Buffer.from(MINI_MDX_B64, 'base64');
  const v2 = path.join(dir, 'mini.mdx');
  fs.writeFileSync(v2, buf);
  // 把头部 GeneratedByEngineVersion="2.0" 改成 "1.2"，模拟 1.x 词典
  const needle = 'GeneratedByEngineVersion="2.0"';
  const idx = buf.indexOf(Buffer.from(needle, 'utf16le'));
  if (idx < 0) throw new Error('fixture header not found');
  const v1buf = Buffer.from(buf);
  Buffer.from('GeneratedByEngineVersion="1.2"', 'utf16le').copy(v1buf, idx);
  const v1 = path.join(dir, 'legacy-v1.mdx');
  fs.writeFileSync(v1, v1buf);
  return { dir, v2, v1, v2b64: buf.toString('base64'), v1b64: v1buf.toString('base64') };
}

async function waitBoot(p, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await p.evaluate(() => !document.documentElement.classList.contains('qz-booting'))) return Date.now() - t0;
    await sleep(40);
  }
  return -1;
}

// 在页面内用真实 File 对象调 enImportVocab，alert 收集到数组返回
async function importMdx(p, b64, fileName) {
  return p.evaluate(async ({ b64, fileName }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], fileName, { type: 'application/octet-stream' });
    const alerts = [];
    const origAlert = window.alert;
    window.alert = m => alerts.push(String(m));
    try {
      await enImportVocab({ files: [file], value: 'C:\\fakepath\\' + fileName });
    } catch (e) {
      alerts.push('THROWN:' + (e && e.message || e));
    } finally {
      window.alert = origAlert;
    }
    const vocab = await idbGet(EN_KEYS.vocabulary) || {};
    const files = await idbGet(EN_KEYS.vocabFiles) || [];
    return {
      alerts,
      words: Object.keys(vocab).sort(),
      meanings: Object.fromEntries(Object.keys(vocab).map(k => [k, String(vocab[k].meaning || '').slice(0, 60)])),
      fileCount: files.length
    };
  }, { b64, fileName });
}

(async () => {
  const fx = makeMdxFiles();
  const browser = await chromium.launch({ channel: 'chrome' });
  const MDICT_RE = /mdict-ts/;

  // ---------- A–D/G：正常网络 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    const errs = [], reqs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    p.on('request', r => reqs.push(r.url()));
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p);
    await sleep(600);

    const early = await p.evaluate(() => ({
      ctor: typeof window.__mdictLibCtor,
      fn: typeof ensureMdictLib,
      Mdict: typeof window.Mdict
    }));
    check('A1 启动期未加载 mdict 解析库（__mdictLibCtor 未定义、window.Mdict 未定义）',
      early.ctor === 'undefined' && early.Mdict === 'undefined' && early.fn === 'function', early);
    check('A2 启动期无任何 mdict-ts 请求', reqs.filter(u => MDICT_RE.test(u)).length === 0, reqs.filter(u => MDICT_RE.test(u)));

    const r1 = await importMdx(p, fx.v2b64, 'mini.mdx');
    const reqAfter1 = reqs.filter(u => MDICT_RE.test(u));
    check('B1 导入 2.0 版 MDX 解析出 5 个词条',
      r1.words.length === 5 && ['apple', 'apply', 'banana', 'take', 'take after'].every(w => r1.words.includes(w)), r1.words);
    check('B2 词条释义非空', r1.words.every(w => String(r1.meanings[w] || '').trim().length > 0), r1.meanings);
    check('B3 提示「导入成功，新增 5 个词条」', r1.alerts.some(a => a.includes('导入成功') && a.includes('5')), r1.alerts);
    check('B4 导入时动态加载了 mdict-ts@1.0.2 浏览器版（+esm）',
      reqAfter1.length === 1 && /mdict-ts@1\.0\.2\/\+esm/.test(reqAfter1[0]), reqAfter1);
    check('B5 词库文件记录已写入', r1.fileCount === 1, r1.fileCount);

    const ctorAfter1 = await p.evaluate(() => typeof window.__mdictLibCtor);
    check('B6 解析库构造函数已缓存', ctorAfter1 === 'function', ctorAfter1);

    // C：同一页再导入一次（另一文件名），已缓存库不重复请求
    const r2 = await importMdx(p, fx.v2b64, 'mini2.mdx');
    const reqAfter2 = reqs.filter(u => MDICT_RE.test(u));
    check('C1 再次导入成功，仍 5 个词条', r2.words.length === 5 && r2.alerts.some(a => a.includes('导入成功')), r2.alerts);
    check('C2 复用已加载的解析库（仍只有 1 次 mdict-ts 请求）', reqAfter2.length === 1, reqAfter2);

    // D：1.x 版 MDX 给出明确提示，不污染词库
    const r3 = await importMdx(p, fx.v1b64, 'legacy-v1.mdx');
    check('D1 1.x 版 MDX 提示「暂不支持 1.x 版 MDX」', r3.alerts.some(a => a.includes('暂不支持 1.x')), r3.alerts);
    check('D2 1.x 版未写入词库（仍 5 个词条）', r3.words.length === 5, r3.words);

    // G：刷新后词库持久化，且启动期仍不请求 mdict
    const reqsBeforeReload = reqs.length;
    await p.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p);
    await sleep(600);
    const afterReload = await p.evaluate(async () => {
      const vocab = await idbGet(EN_KEYS.vocabulary) || {};
      return { n: Object.keys(vocab).length, ctor: typeof window.__mdictLibCtor };
    });
    const reqsAfterReload = reqs.slice(reqsBeforeReload).filter(u => MDICT_RE.test(u));
    check('G1 刷新后词库仍为 5 个词条', afterReload.n === 5, afterReload);
    check('G2 刷新后启动期重新变为未加载库且无 mdict 请求',
      afterReload.ctor === 'undefined' && reqsAfterReload.length === 0, { afterReload, reqsAfterReload });
    check('H1 正常段无 JS 报错', errs.length === 0, errs.slice(0, 2));
    await ctx.close();
  }

  // ---------- E/F：断网 + 恢复重试 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    let blockMdict = true;
    await p.route(MDICT_RE, route => blockMdict ? route.abort('internetdisconnected') : route.continue());
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p);
    await sleep(400);

    const r4 = await importMdx(p, fx.v2b64, 'mini.mdx');
    check('E1 断网导入给出「MDX 解析库加载失败（需要联网）」提示',
      r4.alerts.some(a => a.includes('MDX 解析库加载失败') && a.includes('需要联网')), r4.alerts);
    check('E2 断网导入未写入词库', r4.words.length === 0, r4.words);
    const ctorFail = await p.evaluate(() => typeof window.__mdictLibCtor);
    check('E3 失败后未残留构造函数缓存', ctorFail === 'undefined', ctorFail);

    blockMdict = false;
    const r5 = await importMdx(p, fx.v2b64, 'mini.mdx');
    check('F1 恢复网络后重试导入成功（5 词条）', r5.words.length === 5 && r5.alerts.some(a => a.includes('导入成功')), r5.alerts);
    check('H2 断网段无 JS 报错', errs.length === 0, errs.slice(0, 2));
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (failed ? `FAILED ${failed}/${results.length}` : `ALL PASS  (${results.length} checks)`));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(2); });
