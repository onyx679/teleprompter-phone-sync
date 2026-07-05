# 远程提词器（Phone Teleprompter）

这是一个可在多设备同步的提词器网页项目：  
一台设备作为控制端（桌面/笔记本），另一台设备作为显示端（手机）。  
两端通过 Cloudflare Worker + WebSocket + Durable Object 同步房间状态。

## 1. 本地克隆与运行（适用于另一台设备）

```bash
git clone <你的 GitHub 仓库地址>
cd <仓库目录>
npm install
npm run build
npm run worker:dev
```

启动后打开：

- 控制端（桌面）：`http://127.0.0.1:8787/controller`
- 显示端（手机/同局域网访问本机）：`http://127.0.0.1:8787/display?room=<房间码>`

> 本地模式下手机需要与运行 Worker 的电脑在同一网络，并用电脑本机IP替换 `127.0.0.1`。

## 2. 为什么要放公网（你现在的需求）

你要的是“另一台设备随时克隆和远程控制”，那就用公网部署：  
控制端和显示端都直接访问同一个公开 URL，不依赖局域网。

### 部署步骤（Cloudflare Workers）

```bash
npm run build
npx wrangler login
npm run worker:deploy
```

部署成功后会得到一个类似：

`https://<你的-workers-subdomain>.workers.dev`

访问：

- 控制端：`https://<你的-workers-subdomain>.workers.dev/controller`
- 显示端：`https://<你的-workers-subdomain>.workers.dev/display?room=<房间码>`

## 3. 跨设备使用流程

1. 先在控制端 `controller` 页面创建房间。
2. 保存/扫码显示的房间码。
3. 另一台设备打开 `display?room=<房间码>` 页面。
4. 在控制端编辑文本、调节速度、暂停/继续、跳转进度，显示端自动同步。

## 4. 说明文件索引

- `src/ControllerView.tsx`：控制端页面
- `src/DisplayView.tsx`：手机显示端页面，含镜像、字体和音频跟读提示
- `src/useRoomSocket.ts`：WebSocket 通信与重连逻辑
- `worker/index.ts`：Cloudflare Worker + 房间状态持久化
- `worker/protocol.ts`：消息/状态结构定义

## 5. 注意事项

- `*.env`、`node_modules`、`dist`、`.wrangler`、Cloudflare 本地运行日志已在 `.gitignore` 中忽略。
- 语音跟读使用浏览器 `SpeechRecognition`，不同浏览器支持程度不一致；建议在 Chrome 上测试。
- `workers.dev` 为正式部署地址时，另一个设备可长期直接访问。

## 6. 常用命令

- `npm run dev`：仅前端开发服务器
- `npm run build`：TypeScript 编译 + Vite 打包
- `npm run worker:dev`：本地启动 Workers 运行时
- `npm run worker:deploy`：部署到 Cloudflare Workers
- `npm run check`：TypeScript 校验

