# 宠粉运营智能体 · 部署说明

工作台里已经有三个东西：侧边栏「智能体」页（对话区 + 5 个场景）、「设置」页里的接口配置（默认脱敏）、工程里的 `workers/deepseek-proxy.js` 中转代码。

站点上线后还需要两步才能真的跑起来。

## 一、部署中转（Cloudflare Worker，免费）

1. 打开 https://dash.cloudflare.com ，注册或登录。
2. 左侧 Workers & Pages → Create Application → Create Worker → Deploy。
3. 点 Edit code，把 `workers/deepseek-proxy.js` 全文粘贴进去，Deploy。
4. 进入这个 Worker → Settings → Variables and Secrets，加一条：
   - 名称 `DEEPSEEK_API_KEY`，值是你的 DeepSeek 密钥，类型选 **Secret**。
   - 可选：`ALLOW_ORIGIN` = `https://1echo2026.github.io`（不填默认允许所有来源）。
5. 复制 Worker 地址，形如 `https://xxx.你的子域.workers.dev/v1/chat/completions`。

## 二、在工作台里填配置

打开 https://1echo2026.github.io/bakery-pro/ → 左侧「设置」：

| 字段 | 填什么 |
| --- | --- |
| 云服务器地址 | 可留空（真正要用后端服务时再填） |
| 大模型接口地址 | 上面复制的 Worker 地址 |
| 模型名称 / 接入点 | `deepseek-chat` |
| API Key | 留空（密钥已经在 Worker 里，不进浏览器） |

点「保存配置」，右上角徽标变「已接通配置」。回到「智能体」页就能对话了。

## 三、为什么不能直接填 DeepSeek 官方地址

DeepSeek 的 `api.deepseek.com` 不开放浏览器跨域，直接填会在控制台报 CORS 错误。中转就是干这个的：浏览器同源请求 Worker，Worker 带上密钥去请求 DeepSeek。

如果哪天真要换成腾讯云：把 Worker 逻辑搬成一台轻量服务器上的 FastAPI/Node 服务，接口路径保持一致（POST + OpenAI 兼容体），前端只改「大模型接口地址」一处即可。

## 四、智能体里固化了的业务口径

- 7 基地顺序：郑州、武汉、成都、西安、北京、新乡、合肥
- 巅峰 4 组；进阶 4 等 × 每等 2 个二选一 = 8 组；金穗盲盒单列
- 话术双模板（汇报版 / 社群版）格式
- 成本表 11 列；分基地采购表列与排序规则
- 期数与日期：从上一期结束次日顺延 7 天

这几条写在 `src/data/agentPrompt.ts` 的系统提示词里，改口径只改这一个文件。
