// DeepSeek 中转（Cloudflare Worker）
// 作用：浏览器不直接持有 API Key，由 Worker 注入 Key 后转发给 DeepSeek。
//
// 部署步骤
// 1. 注册 / 登录 https://dash.cloudflare.com ，进入 Workers & Pages → Create → Worker。
// 2. 把本文件内容整体粘贴替换掉默认代码，Deploy。
// 3. 进入该 Worker → Settings → Variables and Secrets，添加：
//      DEEPSEEK_API_KEY   （你的 DeepSeek 密钥，类型选 Secret）
//      ALLOW_ORIGIN       （可选，填你的站点 https://1echo2026.github.io，不填默认 *）
// 4. 拿到地址形如 https://xxx.你的子域.workers.dev/v1/chat/completions，
//    填进工作台「设置 → 大模型接口地址」，模型名填 deepseek-chat，API Key 可留空。
//
// 说明：Worker 侧已注入 Key，前端「设置」里的 API Key 留空即可，这样密钥完全不进浏览器。

const UPSTREAM = 'https://api.deepseek.com/v1/chat/completions';

export default {
  async fetch(request, env) {
    const allow = env.ALLOW_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': allow,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'method not allowed' }), {
        status: 405,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return new Response(JSON.stringify({ error: 'invalid json' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // 白名单：只允许前端传 model / messages / temperature 等常用字段
    const payload = {
      model: body.model || 'deepseek-chat',
      messages: body.messages || [],
      temperature: typeof body.temperature === 'number' ? body.temperature : 0.3,
      stream: false,
    };
    if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
      return new Response(JSON.stringify({ error: 'messages required' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  },
};
