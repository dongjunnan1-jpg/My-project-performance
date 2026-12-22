'use strict';
const UPSTREAM = 'https://tts.wangwangit.com/v1/audio/speech';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};
function out(code, headers, body, b64) {
  return { statusCode: code, headers: Object.assign({}, CORS, headers || {}), body: body || '', isBase64Encoded: !!b64 };
}
exports.main = async function (event) {
  event = event || {};
  const method = String(event.httpMethod || (event.requestContext && event.requestContext.http && event.requestContext.http.method) || 'POST').toUpperCase();
  if (method === 'OPTIONS') return out(204, {}, '');
  if (method !== 'POST') return out(405, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '仅支持 POST' }));
  let raw = event.body || (event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '');
  let data = raw;
  if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (e) { return out(400, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '请求体不是合法 JSON' })); } }
  const input = String((data && (data.input || data.text)) || '').trim();
  const voice = String((data && data.voice) || 'zh-CN-XiaoxiaoNeural').trim();
  if (!input) return out(400, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '缺少 input 文本' }));
  if (input.length > 4000) return out(413, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '文本过长（上限 4000 字）' }));
  if (!/^[A-Za-z0-9-]{3,60}$/.test(voice)) return out(400, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: 'voice 不合法' }));
  const ctrl = new AbortController();
  const timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 28000);
  try {
    const resp = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': UA,
        'Origin': 'https://tts.wangwangit.com',
        'Referer': 'https://tts.wangwangit.com/'
      },
      body: JSON.stringify({ input: input, voice: voice }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (!resp.ok) {
      const t = await resp.text().catch(function () { return ''; });
      return out(502, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '上游 HTTP ' + resp.status + (t ? '：' + t.slice(0, 100) : '') }));
    }
    const ct = String(resp.headers.get('content-type') || '');
    const ab = await resp.arrayBuffer();
    if (ab.byteLength < 512) return out(502, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '上游返回空音频' }));
    return out(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Upstream-Type': ct || 'audio/mpeg' }, Buffer.from(ab).toString('base64'), true);
  } catch (e) {
    clearTimeout(timer);
    return out(504, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ error: '合成失败：' + (e && (e.message || e.name) || 'timeout') }));
  }
};
