# AI 备忘录

单用户、自托管的 AI 备忘录应用。支持自然语言整理、标签与分类、关键词/语义搜索、提醒、图片识别、时间线记录和自动备份。

## 功能

- AI 润色整理备忘，支持 OpenAI 兼容 API，并可从文字或图片中识别信息。
- 按分类和标签浏览；关键词搜索覆盖标题、正文、原始草稿、标签及追加记录，另有 AI 语义搜索。
- 备忘支持置顶、归档、提醒时间与追加记录时间线。
- 标签可重命名或合并，合并时自动去重并批量更新关联备忘。
- Telegram（通过 OpenClaw 消息通道）或 Webhook 到期通知。
- JSON/Markdown 导出与 JSON 合并恢复。
- 自动创建 SQLite 快照并上传 WebDAV（如坚果云），支持配置保留数量。
- 带 Bearer Token 的外部快捷录入 API：`POST /api/external/memos`。

## 环境要求

- Node.js 20 或更高版本（推荐 Node.js 22+）
- npm
- SQLite 由 `better-sqlite3` 内嵌使用，无需单独安装数据库服务

## 安装与配置

```bash
git clone git@github.com:zutiins/memo.git
cd memo
npm ci
cp .env.example .env
```

编辑 `.env`：

- `APP_PASSWORD`：应用登录密码。
- `SESSION_SECRET`：至少 32 字符的随机会话密钥。
- `PORT` / `HOST`：监听端口与地址；生产部署建议仅绑定 `127.0.0.1`，由反向代理提供 HTTPS。
- `DATABASE_PATH`：SQLite 文件路径，默认 `./data/ai-memo.sqlite`。
- `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`：OpenAI 兼容 AI 服务配置。
- `REMINDER_TELEGRAM_ENABLED`、`REMINDER_TELEGRAM_CHAT_ID`：Telegram 通知配置。Telegram 投递使用主机上已配置并可用的 OpenClaw CLI；若不启用，可配置 `REMINDER_WEBHOOK_URL`。
- `BACKUP_ENABLED`：启用后端自动备份。
- `BACKUP_ENCRYPTION_KEY`：**必须**是用 `openssl rand -hex 32` 生成的 64 位十六进制密钥。自动备份会移除 API Key、登录密码哈希、外部录入 Token、WebDAV 密码及提醒 Webhook 后，再以 AES-256-GCM 加密。密钥丢失后备份无法恢复。
- `BACKUP_WEBDAV_URL`、`BACKUP_WEBDAV_USERNAME`、`BACKUP_WEBDAV_PASSWORD`、`BACKUP_WEBDAV_DIR`：WebDAV 目的地和凭据。坚果云请使用其 WebDAV 应用密码，不要复用登录密码。
- `BACKUP_INTERVAL_HOURS`：备份间隔小时数，默认 168（每周）。
- `BACKUP_KEEP`：本地和 WebDAV 各自保留的快照数，默认 2。

`.env` 包含秘密信息，禁止提交或公开。项目 `.gitignore` 已忽略 `.env`、数据库、备份、依赖目录和构建产物。

## 开发

分别启动 API 服务和 Vite 开发服务器：

```bash
npm run dev
```

默认 API 监听 `.env` 中的 `HOST` 与 `PORT`。Vite 开发服务使用 `vite.config.js` 设置的端口及 API 代理。

也可分别运行：

```bash
npm run dev:server
npm run dev:web
```

## 测试与生产构建

```bash
npm test
npm run build
```

生产环境启动：

```bash
NODE_ENV=production npm start
```

部署时建议使用 systemd、容器或其他进程管理器托管服务，并将反向代理配置为仅转发到本机监听地址。应用用户应对数据库目录和自动备份目录具有读写权限。

## 数据、备份与恢复

- 默认数据库：`data/ai-memo.sqlite`。此文件以及 SQLite 的 WAL/SHM 文件不得提交到 Git。
- 自动快照目录：`backups/auto/`。启用 WebDAV 后会按设定间隔生成脱敏后的 AES-256-GCM 加密快照（`.sqlite.enc`）并上传；本地和云端分别仅保留最近 `BACKUP_KEEP` 份，默认各 2 份。临时明文快照会在任务结束时删除。
- 设置界面可立即执行一次备份并上传坚果云，也可手动下载 JSON 备份或 Markdown ZIP。
- 恢复入口接受 JSON 备份并按备忘 ID 合并；同 ID 数据更新，备份中的追加记录一并导入。
- 恢复加密快照前先复制到隔离目录，再执行：
  ```bash
  BACKUP_ENCRYPTION_KEY='你的64位十六进制密钥' node scripts/decrypt-backup.js backups/auto/ai-memo-*.sqlite.enc /安全目录/restored.sqlite
  ```
  解密后的数据库不含登录密码、AI Key、外部 Token、WebDAV 密码和提醒 Webhook；恢复后必须重新设置这些值。
- 建议定期在隔离环境验证恢复流程。云端凭据仅放在服务器 `.env` 或服务器端设置中，不放入前端、备份或 Git。

## 外部录入 API

在设置界面生成 Bearer Token 后，调用：

```bash
curl -X POST 'https://your-host.example/api/external/memos' \
  -H 'Authorization: Bearer YOUR_EXTERNAL_API_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{"text":"记下这条信息","auto_polish":true}'
```

Token 只应保存于可信客户端，不要提交到仓库或放进浏览器前端。
