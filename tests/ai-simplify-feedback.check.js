/**
 * 回归：AI 简化解析「点了没反应」的四条成因，必须给出可见反馈 —— 2026-12-10m
 *
 * 用户报障（2026-12-10）：
 *   某些题点「🤖 AI 简化解析」点很多次都没任何反应；同一程序里别的题却有反应。
 *
 * 根因（改前）：simplifySolution 有三处**静默 return**，界面上不留任何痕迹：
 *   ① filteredQuestions 里找不到该 key（正文被释放成壳 / 列表重算后 key 漂移）；
 *   ② 题目对象没有 solution；
 *   ③ 结果容器 #ai-<key> 取不到（同 key 多卡时 getElementById 只返回第一张）。
 *   另有两条会让按钮「永久点不动」：并发锁 __simplifyingKeys[key]=true 一旦没收尾，
 *   该题之后永远静默；提示词构造在 try 之外抛错，则 disabled=true 与锁一起卡死。
 *
 * 本次口径：
 *   A1 并发锁未过期（且无流式内容）→ 结果区出现「⏳ 上一次生成还没结束」
 *   A2 并发锁超过 150 秒 → 自动重置并重新发起（按钮进入 busy 态）
 *   A3 filteredQuestions 被清空 → 按 key 重载正文后仍能发起，不再静默
 *   A4 正文重载后仍取不到题目 → 结果区出现「未找到这道题」
 *   A5 提示词构造抛错 → 结果区出现「生成请求失败」，且 busy 态被解除
 *   A6 全程无 pageerror
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ai-simplify-feedback.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

// 最小夹具：1 道带原解析的言语题
const FIXTURE = path.join(os.tmpdir(), 'qz_ai_feedback_fixture.json');
fs.writeFileSync(FIXTURE, JSON.stringify({
  name: 'AI反馈回归_单题',
  _zone: 'gk',
  questionCount: 1,
  questions: [{
    id: 'ai-feedback-1',
    content: '<p>在一般印象里，香水是比较晚近的舶来品，但这里的“香水”指的是…</p>',
    accessories: [{ options: ['先后 遍及', '率先 风靡', '抢先 享誉', '分别 席卷'] }],
    correctAnswer: { choice: '1', type: 201 },
    solution: '<p>第一空“率先”与后文呼应；第二空“风靡”表示盛行。故选 B。</p>',
    source: '2026年湖北省公务员录用考试《行测》题（网友回忆版）第34题',
    bigCategory: '言语理解', subCategory: '逻辑填空', leafCategory: '实词辨析'
  }]
}), 'utf8');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  // 拦掉真实网络：AI 请求一律 401，避免测试依赖外网与真实 key
  await page.route('**/*', route => {
    const u = route.request().url();
    if (/chat\/completions|\/v1\//.test(u)) {
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"test 401"}}' });
    }
    return route.continue();
  });

  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
  await page.setInputFiles('#fileInput', FIXTURE);
  await page.waitForTimeout(3500);

  // 注入可用配置，跳过「未配置 Key」分支
  await page.evaluate(() => {
    aiConfig.apiKey = 'sk-test-fake';
    aiConfig.provider = 'deepseek';
    if (!aiConfig.model) aiConfig.model = 'deepseek-chat';
  });

  const KEY = await page.evaluate(() => {
    const m = /simplifySolution\('([^']+)'/.exec(document.querySelector('.q-ai-btn').getAttribute('onclick'));
    return m ? m[1] : null;
  });
  check('F0 夹具已渲染且取到 key', !!KEY, KEY || 'no key');

  const state = () => page.evaluate(() => {
    const card = document.querySelector('.question');
    const r = card && card.querySelector('.q-ai-result');
    const btn = card && card.querySelector('.q-ai-btn');
    return {
      txt: r ? r.innerText.replace(/\s+/g, ' ').slice(0, 80) : '',
      busy: !!(btn && btn.classList.contains('is-busy')),
      disabled: !!(btn && btn.disabled)
    };
  });
  const clearResult = () => page.evaluate(() => {
    const r = document.querySelector('.q-ai-result');
    if (r) { r.className = 'q-ai-result'; r.innerHTML = ''; }
  });
  const btn = page.locator('.q-ai-btn').first();

  console.log('\n【A1】并发锁未过期 → 明确告知，而不是静默');
  await page.evaluate(k => {
    window.__simplifyingKeys = window.__simplifyingKeys || {};
    window.__simplifyingKeys[k] = Date.now();
  }, KEY);
  await clearResult();
  await btn.click({ force: true });
  await page.waitForTimeout(400);
  let st = await state();
  check('A1 出现「上一次生成还没结束」', /上一次生成还没结束/.test(st.txt), st.txt);

  console.log('\n【A2】并发锁超过 150 秒 → 自动重置并重新发起');
  await page.evaluate(k => { window.__simplifyingKeys[k] = Date.now() - 200000; }, KEY);
  await clearResult();
  await btn.click({ force: true });
  await page.waitForTimeout(600);
  st = await state();
  check('A2 重新进入生成态（busy 且按钮未 disabled）', st.busy && !st.disabled,
    `busy=${st.busy}, disabled=${st.disabled}`);
  await page.waitForTimeout(7500);   // 等假 key 的 3 次重试收尾

  console.log('\n【A3】列表被清空 → 按 key 重载正文后仍能发起');
  await page.evaluate(() => { try { filteredQuestions = []; } catch (e) {} });
  await clearResult();
  await btn.click({ force: true });
  await page.waitForTimeout(800);
  st = await state();
  check('A3 不再静默（busy 或给出明确文案）', st.busy || /未找到|没有原解析|失败/.test(st.txt),
    `busy=${st.busy}, txt=${st.txt}`);
  await page.waitForTimeout(7500);

  console.log('\n【A4】正文重载失败 → 明确说「未找到这道题」');
  await page.evaluate(() => {
    try { filteredQuestions = []; } catch (e) {}
    window.__origLoadQF = window.loadQuestionFile || loadQuestionFile;
    // 模拟正文读不回来：重载直接失败
    try { loadQuestionFile = function () { return Promise.reject(new Error('test: body load failed')); }; } catch (e) {}
    window.loadQuestionFile = loadQuestionFile;
    // 把内存里的文件退化成壳（正文不在内存），逼 rehydrate 走重载
    window.__savedQ = window.__savedQ || {};
    Object.keys(db.gk || {}).forEach(fid => {
      const f = db.gk[fid];
      if (f && Array.isArray(f.questions)) { window.__savedQ[fid] = f.questions; f[BODY_SHELL_MARK] = true; delete f.questions; }
    });
  });
  await clearResult();
  await btn.click({ force: true });
  await page.waitForTimeout(800);
  st = await state();
  check('A4 出现「未找到这道题」', /未找到这道题/.test(st.txt), st.txt);

  console.log('\n【A5】提示词构造抛错 → 报错并解除忙态');
  await page.evaluate(() => {
    // 恢复加载器与壳标记：正文重新可读，保证能走到构造阶段
    try { loadQuestionFile = window.__origLoadQF; } catch (e) {}
    window.loadQuestionFile = window.__origLoadQF;
    Object.keys(db.gk || {}).forEach(fid => {
      const f = db.gk[fid];
      if (f && f[BODY_SHELL_MARK] === true) {
        delete f[BODY_SHELL_MARK];
        if (!Array.isArray(f.questions) && window.__savedQ && window.__savedQ[fid]) f.questions = window.__savedQ[fid];
      }
    });
    window.__origBSP = buildSimplifySystemPrompt;
    buildSimplifySystemPrompt = function () { throw new Error('测试注入：构造失败'); };
  });
  await page.evaluate(() => { try { filteredQuestions = []; } catch (e) {} });
  await clearResult();
  await btn.click({ force: true });
  await page.waitForTimeout(1200);
  st = await state();
  const a5txt = await page.evaluate(() => {
    const r = document.querySelector('.q-ai-result');
    return r ? r.innerText.replace(/\s+/g, ' ').slice(0, 80) : '';
  });
  check('A5 出现「生成请求失败」且不再 busy', /生成请求失败/.test(a5txt) && !st.busy,
    `txt=${a5txt}, busy=${st.busy}`);

  console.log('\n【A6】无 JS 报错');
  check('A6 无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + (fails ? `❌ 失败 ${fails} 项` : '✅ 全部通过'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
