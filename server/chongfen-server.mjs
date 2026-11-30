// 宠粉活动自动化 · 服务端（零依赖 Node 18+）
//
// 接口：
//   GET  /api/health     健康检查
//   POST /api/materials  素材生成（转发 DeepSeek）
//   POST /api/audit      批量审核中奖记录
//   POST /api/sync       单条中奖记录：审核 + 写飞书多维表
//
// 启动：node chongfen-server.mjs
// 配置：默认读 /etc/chongfen/env（KEY=VALUE 每行一条），可用 ENV_FILE 覆盖

import http from 'node:http';
import fs from 'node:fs';

const CFG_FILE = process.env.ENV_FILE || '/etc/chongfen/env';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

function loadEnv() {
  const cfg = { ...process.env };
  try {
    const text = fs.readFileSync(CFG_FILE, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      cfg[k] = v;
    }
  } catch (e) {
    console.warn(`[cfg] 未读到 ${CFG_FILE}，仅用环境变量`);
  }
  return cfg;
}

const CFG = loadEnv();
const DEEPSEEK_URL = CFG.DEEPSEEK_URL || 'https://api.deepseek.com/v1/chat/completions';
const BASES = ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'];

const CORS = {
  'Access-Control-Allow-Origin': CFG.ALLOW_ORIGIN || '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

const send = (res, status, data) => {
  const body = JSON.stringify(data);
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 4 * 1024 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });

// ===== 审核规则（与前端 auditRules 同口径）=====
const num = (v) => {
  const n = Number(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

function dayOf(r) {
  const t = String(r.timeText || '');
  const m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if (r.timeMs) {
    const d = new Date(Number(r.timeMs));
    if (!Number.isNaN(d.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }
  }
  return '';
}

function auditOpts(over) {
  return {
    start: over?.start || CFG.AUDIT_START || '',
    end: over?.end || CFG.AUDIT_END || '',
    minAmount: Number(over?.minAmount ?? CFG.AUDIT_MIN_AMOUNT ?? 999),
    peakAmount: Number(over?.peakAmount ?? CFG.AUDIT_PEAK_AMOUNT ?? 20000),
    maxDraws: Number(over?.maxDraws ?? CFG.AUDIT_MAX_DRAWS ?? 1),
  };
}

function auditOne(r, opts, seenPhone, seenPrize) {
  const reasons = [];
  let reject = false;
  let review = false;
  const add = (lv, msg) => {
    reasons.push(msg);
    if (lv === 'reject') reject = true;
    if (lv === 'review') review = true;
  };

  const missing = [];
  if (!String(r.name || '').trim()) missing.push('姓名');
  if (!String(r.base || '').trim()) missing.push('基地');
  if (!String(r.phone || '').trim()) missing.push('手机号');
  if (!String(r.gonghao || '').trim()) missing.push('工号');
  if (missing.length) add('reject', `缺少必填信息：${missing.join('、')}`);

  const phone = String(r.phone || '').trim();
  if (phone && !/^1[3-9]\d{9}$/.test(phone)) add('reject', `手机号格式异常：${phone}`);
  const base = String(r.base || '').trim();
  if (base && !BASES.includes(base)) add('reject', `基地不在名单内：${base}`);

  const day = dayOf(r);
  if (opts.start && day && day < opts.start) add('reject', `早于活动开始日（${day}）`);
  if (opts.end && day && day > opts.end) add('reject', `晚于活动结束日（${day}）`);
  if (!day) add('review', '缺少中奖时间');

  if (phone) {
    const used = seenPhone.get(phone) || 0;
    if (used >= opts.maxDraws) add('reject', `同一手机号本期已中奖 ${used} 次，超过 ${opts.maxDraws} 次`);
    seenPhone.set(phone, used + 1);
  }

  const amount = num(r.amount);
  const pool = String(r.pool || '');
  if (/巅峰/.test(pool)) {
    if (amount < opts.peakAmount) add('review', `巅峰池要求 ${opts.peakAmount} 元，本单 ${amount} 元`);
  } else if (amount < opts.minAmount) {
    add('review', `进阶池要求 ${opts.minAmount} 元，本单 ${amount} 元`);
  }

  const prize = String(r.prize || '').trim();
  if (prize) {
    const got = (seenPrize.get(prize) || 0) + 1;
    seenPrize.set(prize, got);
    const stock = (CFG.STOCK && safeJson(CFG.STOCK)) || null;
    if (stock && Object.prototype.hasOwnProperty.call(stock, prize) && got > stock[prize]) {
      add('review', `「${prize}」已发 ${got} 份，超库存 ${stock[prize]}`);
    }
  }
  if (/谢谢参与/.test(prize)) add('reject', '谢谢参与不入兑奖名单');

  const verdict = reject ? 'reject' : review ? 'review' : 'pass';
  return { verdict, reasons, text: reasons.join('；') || '全部规则通过' };
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

// ===== 飞书 =====
let tokenCache = { token: '', expire: 0 };

async function tenantToken() {
  if (tokenCache.token && Date.now() < tokenCache.expire) return tokenCache.token;
  const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: CFG.FEISHU_APP_ID, app_secret: CFG.FEISHU_APP_SECRET }),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`飞书取 token 失败：${j.msg || j.code}`);
  tokenCache = { token: j.tenant_access_token, expire: Date.now() + (j.expire - 60) * 1000 };
  return tokenCache.token;
}

function mapFields(record, extra) {
  const map = CFG.FEISHU_FIELD_MAP ? safeJson(CFG.FEISHU_FIELD_MAP) || {} : {};
  const fields = {};
  for (const k of Object.keys(record)) {
    const name = map[k] || k;
    const v = record[k];
    if (v === undefined || v === null || v === '') continue;
    fields[name] = typeof v === 'number' ? v : String(v);
  }
  for (const k of Object.keys(extra)) {
    fields[map[k] || k] = extra[k];
  }
  return fields;
}

async function writeRecord(record, extra) {
  const token = await tenantToken();
  const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/records`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: mapFields(record, extra || {}) }),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`写飞书失败：${j.msg || j.code}`);
  return j.data;
}

// ===== 路由 =====
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname.replace(/\/$/, '') || '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  if (path === '/api/health' || path === '/health') {
    send(res, 200, {
      ok: true,
      time: new Date().toISOString(),
      deepseek: Boolean(CFG.DEEPSEEK_API_KEY),
      feishu: Boolean(CFG.FEISHU_APP_ID && CFG.FEISHU_APP_SECRET && CFG.FEISHU_APP_TOKEN),
      model: CFG.DEFAULT_MODEL || 'deepseek-chat',
    });
    return;
  }

  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'method not allowed' });
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    send(res, 400, { ok: false, error: String(e.message || e) });
    return;
  }

  try {
    if (path === '/api/verify-password' || path === '/verify-password') {
      const expect = CFG.UNLOCK_PASSWORD || '';
      if (!expect) {
        send(res, 500, { ok: false, error: '服务端未配置 UNLOCK_PASSWORD' });
        return;
      }
      const pass = String((body && body.password) || '').trim();
      if (pass === expect) send(res, 200, { ok: true });
      else send(res, 200, { ok: false, error: '密码不正确' });
      return;
    }

    if (path === '/api/materials' || path === '/materials') {
      const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const key = CFG.DEEPSEEK_API_KEY || bearer;
      if (!key) {
        send(res, 500, { ok: false, error: '没有可用的 DeepSeek Key：服务端未配置，请求头也没带' });
        return;
      }
      const upstream = await fetch(DEEPSEEK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: body.model || CFG.DEFAULT_MODEL || 'deepseek-chat',
          messages: body.messages || [],
          temperature: typeof body.temperature === 'number' ? body.temperature : 0.3,
          stream: false,
        }),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
      return;
    }

    if (path === '/api/audit' || path === '/audit') {
      const list = Array.isArray(body.records) ? body.records : [];
      const opts = auditOpts(body.options);
      const seenPhone = new Map();
      const seenPrize = new Map();
      const results = list.map((r) => ({ ...auditOne(r, opts, seenPhone, seenPrize), record: r }));
      send(res, 200, { ok: true, total: results.length, results });
      return;
    }

    if (path === '/api/sync' || path === '/sync') {
      const rec = body.record || body;
      const opts = auditOpts();
      const result = auditOne(rec, opts, new Map(), new Map());
      let wrote = false;
      let err = '';
      if (CFG.FEISHU_APP_ID && CFG.FEISHU_APP_SECRET && CFG.FEISHU_APP_TOKEN && CFG.FEISHU_TABLE_ID) {
        try {
          await writeRecord(rec, { auditStatus: result.verdict, auditNote: result.text });
          wrote = true;
        } catch (e) {
          err = String(e.message || e);
        }
      } else {
        err = '飞书表未配置，记录只审核未入库';
      }
      send(res, 200, { ok: wrote || !err, verdict: result.verdict, reasons: result.reasons, wrote, error: err });
      return;
    }

    send(res, 404, { ok: false, error: `unknown path ${path}` });
  } catch (e) {
    console.error('[err]', e);
    send(res, 500, { ok: false, error: String(e.message || e) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[chongfen] listening on http://${HOST}:${PORT}`);
  console.log(`[chongfen] config=${CFG_FILE} deepseek=${Boolean(CFG.DEEPSEEK_API_KEY)} feishu=${Boolean(CFG.FEISHU_APP_ID)}`);
});
