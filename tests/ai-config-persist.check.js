/**
 * 右下角 AI 设置：密钥按服务商分别保存/读取 回归测试（2026-12-16）
 *
 * 背景：用户反馈「AI 设置入口之前没问题，现在每次都要重新输入密钥，切换不同模型都是一个密钥」。
 * 根因：init() 里在补 updateSidebarTimer() 时误删了 loadAIConfig() 调用 →
 *   aiConfig 永远保持默认空值；每次打开面板 key 都是空白；切换服务商时会把
 *   providerConfigs 整个覆盖成只含当前服务商（且 apiKey 为空）→ 所有服务商密钥全丢。
 *
 * 断言：
 *   A 初始化恢复了 loadAIConfig()：多服务商存档加载后 aiConfig 正确，面板预填当前 key/model
 *   B 切换服务商：各自显示自己保存的 key 和模型，不会串用/覆盖别家
 *   C 改一家 key 后保存：三家配置全部保留，只更新改动的那家
 *   D 刷新页面：当前服务商、key、模型仍在，无需重新输入
 *   E 请求头使用当前服务商的 key（gemini 额外 x-goog-api-key）
 *   F 兜底合并：内存里 providerConfigs 缺失时保存也不会冲掉其它服务商
 *   G 旧版顶层单服务商存档可正常迁移显示
 *   H 无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

const MULTI = {
  provider: 'deepseek', apiKey: 'sk-deepseek', model: 'deepseek-flash',
  providerConfigs: {
    deepseek: { apiKey: 'sk-deepseek', model: 'deepseek-flash' },
    zhipu: { apiKey: 'zhipu-key-123', model: 'glm-4-flash' },
    gemini: { apiKey: 'AIza-gemini-456', model: 'gemini-3.1-flash-lite' }
  },
  enableSearch: false, enableThinking: false
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  // 只在第一次加载时注入种子；reload 不覆盖，用来验证真实持久化
  await ctx.addInitScript((seed) => {
    try {
      if (!sessionStorage.getItem('__ai_test_seeded')) {
        localStorage.setItem('qz_ai_config', JSON.stringify(seed));
        sessionStorage.setItem('__ai_test_seeded', '1');
      }
    } catch (e) {}
  }, MULTI);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(4500);

  // A 初始化加载 + 面板预填
  const a = await p.evaluate(() => ({
    cfg: { provider: aiConfig.provider, apiKey: aiConfig.apiKey, model: aiConfig.model },
    loadedFlag: !!window.__aiConfigLoaded,
    keyDom: document.getElementById('aiKey').value,
    modelDom: document.getElementById('aiModel').value,
    provDom: document.getElementById('aiProvider').value,
  }));
  check('A1 初始化已读取存档：aiConfig 带出 provider/key/model', a.cfg.provider === 'deepseek' && a.cfg.apiKey === 'sk-deepseek' && a.cfg.model === 'deepseek-flash' && a.loadedFlag, a);
  check('A2 面板打开前 key/model 已预填，无需重输', a.keyDom === 'sk-deepseek' && a.modelDom === 'deepseek-flash' && a.provDom === 'deepseek', a);

  await p.evaluate(() => document.getElementById('aiSettingsBtn').click());
  await sleep(350);
  const a3 = await p.evaluate(() => ({
    shown: document.getElementById('aiPanel').classList.contains('show'),
    keyDom: document.getElementById('aiKey').value,
    modelDom: document.getElementById('aiModel').value,
  }));
  check('A3 点击右下角入口打开面板：当前密钥与模型正常显示', a3.shown && a3.keyDom === 'sk-deepseek' && a3.modelDom === 'deepseek-flash', a3);

  // B 切换服务商
  const sw = async (val) => {
    await p.evaluate((v) => {
      const s = document.getElementById('aiProvider');
      s.value = v;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
    await sleep(150);
    return p.evaluate(() => ({
      key: document.getElementById('aiKey').value,
      model: document.getElementById('aiModel').value,
      prov: aiConfig.provider,
      ls: JSON.parse(localStorage.getItem('qz_ai_config')),
    }));
  };
  const b1 = await sw('zhipu');
  check('B1 切到智谱：显示智谱自己的密钥和模型', b1.key === 'zhipu-key-123' && b1.model === 'glm-4-flash' && b1.prov === 'zhipu', b1);
  check('B2 切换后三家配置都还在（没有互相覆盖）', b1.ls.providerConfigs.deepseek.apiKey === 'sk-deepseek' && b1.ls.providerConfigs.zhipu.apiKey === 'zhipu-key-123' && b1.ls.providerConfigs.gemini.apiKey === 'AIza-gemini-456', b1.ls.providerConfigs);
  const b3 = await sw('gemini');
  check('B3 切到 Gemini：显示 Gemini 自己的密钥和模型', b3.key === 'AIza-gemini-456' && b3.model === 'gemini-3.1-flash-lite' && b3.prov === 'gemini', b3);
  const b4 = await sw('deepseek');
  check('B4 切回 DeepSeek：原密钥/模型完整保留', b4.key === 'sk-deepseek' && b4.model === 'deepseek-flash' && b4.prov === 'deepseek', b4);

  // C 修改智谱 key 后保存
  await sw('zhipu');
  await p.evaluate(() => {
    document.getElementById('aiKey').value = 'zhipu-key-NEW';
    document.getElementById('aiModel').value = 'glm-4-flash';
    saveAISettings();
  });
  await sleep(250);
  const c = await p.evaluate(() => JSON.parse(localStorage.getItem('qz_ai_config')));
  check('C1 保存后仅更新智谱，DeepSeek/Gemini 密钥未被清掉',
    c.provider === 'zhipu' && c.providerConfigs.zhipu.apiKey === 'zhipu-key-NEW' &&
    c.providerConfigs.deepseek.apiKey === 'sk-deepseek' && c.providerConfigs.gemini.apiKey === 'AIza-gemini-456', c);

  // D 刷新页面
  await p.reload({ waitUntil: 'load' });
  await sleep(4500);
  const d = await p.evaluate(() => ({
    prov: document.getElementById('aiProvider').value,
    key: document.getElementById('aiKey').value,
    model: document.getElementById('aiModel').value,
    cfg: { provider: aiConfig.provider, apiKey: aiConfig.apiKey, model: aiConfig.model },
    provConfigs: aiConfig.providerConfigs,
  }));
  check('D1 刷新后仍是智谱并带出新密钥，不需要重新输入', d.prov === 'zhipu' && d.key === 'zhipu-key-NEW' && d.model === 'glm-4-flash' && d.cfg.apiKey === 'zhipu-key-NEW', d);
  check('D2 刷新后其它服务商密钥也都保留', d.provConfigs.deepseek.apiKey === 'sk-deepseek' && d.provConfigs.gemini.apiKey === 'AIza-gemini-456', d.provConfigs);

  // E 请求头按当前服务商取 key
  const e = await p.evaluate(() => {
    const z = aiAuthHeaders();
    const oldProv = aiConfig.provider, oldKey = aiConfig.apiKey;
    aiConfig.provider = 'gemini'; aiConfig.apiKey = aiConfig.providerConfigs.gemini.apiKey;
    const g = aiAuthHeaders();
    aiConfig.provider = oldProv; aiConfig.apiKey = oldKey;
    return { z, g };
  });
  check('E1 智谱请求头使用智谱 Key', e.z['Authorization'] === 'Bearer zhipu-key-NEW', e.z);
  check('E2 Gemini 请求头使用 Gemini Key（Authorization + x-goog-api-key）', e.g['Authorization'] === 'Bearer AIza-gemini-456' && e.g['x-goog-api-key'] === 'AIza-gemini-456', e.g);

  // F 兜底合并：故意清空内存 providerConfigs 再保存当前服务商，别家仍不丢
  const f = await p.evaluate(() => {
    const keep = aiConfig.providerConfigs.zhipu;
    aiConfig.providerConfigs = {};
    document.getElementById('aiKey').value = keep.apiKey;
    document.getElementById('aiModel').value = keep.model;
    saveCurrentAIProviderConfig(); saveAIConfig();
    return JSON.parse(localStorage.getItem('qz_ai_config')).providerConfigs;
  });
  check('F1 内存配置缺失时保存也会合并回其它服务商密钥',
    f.deepseek && f.deepseek.apiKey === 'sk-deepseek' && f.gemini && f.gemini.apiKey === 'AIza-gemini-456' && f.zhipu.apiKey === 'zhipu-key-NEW', f);

  // G 旧版顶层单服务商存档
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.addInitScript(() => {
    try { localStorage.setItem('qz_ai_config', JSON.stringify({ provider: 'deepseek', apiKey: 'sk-legacy-999', model: 'deepseek-flash' })); } catch (e) {}
  });
  const p2 = await ctx2.newPage();
  const errs2 = [];
  p2.on('pageerror', e => errs2.push(String(e)));
  await p2.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(4500);
  const g = await p2.evaluate(() => ({
    key: document.getElementById('aiKey').value,
    model: document.getElementById('aiModel').value,
    prov: document.getElementById('aiProvider').value,
    provConfigs: aiConfig.providerConfigs,
  }));
  check('G1 旧版顶层单服务商存档正常显示并迁移到 providerConfigs',
    g.key === 'sk-legacy-999' && g.model === 'deepseek-flash' && g.prov === 'deepseek' && g.provConfigs.deepseek.apiKey === 'sk-legacy-999', g);

  check('H1 全程无 JS 报错', errs.length === 0 && errs2.length === 0, { errs, errs2 });

  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
