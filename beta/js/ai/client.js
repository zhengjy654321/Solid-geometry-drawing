/*
 * OpenAI 兼容的 Chat Completions 客户端（DeepSeek / MiniMax / OpenAI / 其他兼容接口），支持流式输出与思考过程。
 */
(function (SG) {
  'use strict';

  function endpoint(baseUrl) {
    let u = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!u) throw new Error('未设置接口地址');
    if (/\/chat\/completions$/.test(u)) return u;
    return u + '/chat/completions';
  }

  function friendly(status, body, provider) {
    let msg = '';
    try { const j = JSON.parse(body); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { msg = body.slice(0, 300); }
    const hint = { 400: '请求格式错误（可能是模型名称不正确）', 401: 'API Key 无效或未填写', 402: '账户余额不足', 403: '没有权限', 404: '接口地址或模型不存在', 422: '参数错误', 429: '请求太频繁或额度用尽，请稍后再试', 500: '服务器错误', 503: '服务器繁忙，请稍后再试' }[status] || '';
    const more = provider === 'minimax' && status === 401 ? '。MiniMax 国内站和国际站的 Key 不通用，请在设置里确认选对了站点'
      : /qw$/.test(provider) && [401, 403, 404].includes(status) ? '。请确认用的是千问AI平台北京地域的 Key，并且已在模型市场开通 ' + (provider === 'minimaxqw' ? 'MiniMax-M4' : '这个 DeepSeek 模型') : '';
    return 'HTTP ' + status + (hint ? '：' + hint : '') + (msg ? '（' + msg + '）' : '') + more;
  }

  const MAX_OUT = 131072; // MiniMax M4：思考也算在输出上限里，设小了会没有回答（官网最大 256K，千问AI平台推荐 128K）

  /**
   * opts: { baseUrl, apiKey, model, messages, provider, think, effort, signal, onDelta({content, reasoning}) }
   * DeepSeek：思考模式默认开启，用 "thinking": {"type": "enabled"/"disabled"} 开关，
   * "reasoning_effort": low/high/max 控制思考强度（见 https://api-docs.deepseek.com/zh-cn/guides/thinking_mode）。
   * 千问AI平台上的 DeepSeek：开关是 enable_thinking，强度档位与官网相同（见 https://platform.qianwenai.com/docs/developer-guides/third-party-models/deepseek.md）。
   * MiniMax M4：思考不能关闭，reasoning_effort 为 low/medium/high/xhigh/max；图片用 detail: high 看得更清（千问AI平台没有这个参数）。
   * 返回 { content, reasoning }
   */
  async function chat(opts) {
    const body = { model: opts.model, messages: opts.messages, stream: true };
    if (opts.provider === 'deepseek') {
      body.thinking = { type: opts.think ? 'enabled' : 'disabled' };
      if (opts.think) body.reasoning_effort = SG.ModelUI.effortFor('deepseek', opts.effort);
    }
    else if (opts.provider === 'deepseekqw') {
      body.enable_thinking = !!opts.think;
      if (opts.think) body.reasoning_effort = SG.ModelUI.effortFor('deepseekqw', opts.effort);
    }
    else if (opts.provider === 'minimax' || opts.provider === 'minimaxqw') {
      body.reasoning_effort = SG.ModelUI.effortFor(opts.provider, opts.effort);
      body.max_completion_tokens = MAX_OUT;
      if (opts.provider === 'minimax') body.messages = opts.messages.map((m) => (Array.isArray(m.content) ? Object.assign({}, m, { content: m.content.map((c) => (c.type === 'image_url' ? { type: 'image_url', image_url: Object.assign({ detail: 'high' }, c.image_url) } : c)) }) : m));
    }
    // OpenAI 推理模型的 reasoning_effort 只有 low / medium / high
    else if (opts.provider === 'openai' && opts.think) body.reasoning_effort = opts.effort === 'low' ? 'low' : opts.effort === 'max' ? 'high' : 'medium';
    let res;
    try {
      res = await fetch(endpoint(opts.baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + opts.apiKey },
        body: JSON.stringify(body),
        signal: opts.signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('网络请求失败：' + e.message + '（请检查网络、接口地址，或该接口是否允许浏览器直接访问）');
    }
    if (!res.ok) throw new Error(friendly(res.status, await res.text(), opts.provider));
    const ctype = res.headers.get('content-type') || '';
    let content = '', reasoning = '', finish = '';
    // MiniMax 有时以 HTTP 200 返回错误，写在 base_resp 里
    const check = (j) => { if (j.base_resp && j.base_resp.status_code) throw new Error(j.base_resp.status_msg || '错误码 ' + j.base_resp.status_code); };
    const cutOff = () => { if (finish === 'length' && !content) throw new Error('思考太长，用完了输出上限还没有写出回答。请把思考强度调低一些再试'); };
    if (!res.body || ctype.includes('application/json')) {
      const j = await res.json();
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      check(j);
      finish = (j.choices && j.choices[0] && j.choices[0].finish_reason) || '';
      const m = (j.choices && j.choices[0] && j.choices[0].message) || {};
      content = m.content || '';
      reasoning = m.reasoning_content || m.reasoning || '';
      cutOff();
      if (opts.onDelta) opts.onDelta({ content, reasoning });
      return { content, reasoning };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let j;
        try { j = JSON.parse(data); } catch (e) { continue; }
        if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
        check(j);
        if (j.choices && j.choices[0] && j.choices[0].finish_reason) finish = j.choices[0].finish_reason;
        const d = (j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message)) || {};
        if (d.content) content += d.content;
        if (d.reasoning_content) reasoning += d.reasoning_content;
        else if (typeof d.reasoning === 'string') reasoning += d.reasoning;
        if (opts.onDelta) opts.onDelta({ content, reasoning });
      }
    }
    cutOff();
    return { content, reasoning };
  }

  SG.AIClient = { chat, endpoint };
})(globalThis.SG = globalThis.SG || {});
