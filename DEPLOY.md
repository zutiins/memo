# 部署与运维

本文只描述通用流程，不包含真实域名、服务器地址和绝对路径。

## 运行方式

- 服务由 systemd 单元 `ai-memo.service` 管理，以独立非 root 用户运行。
- 应用只监听本机回环地址，公网访问经 Cloudflare Tunnel 转发，不要在防火墙放行应用端口。
- 数据存放在项目内的 `data/` 目录，自动备份写入 `backups/`；两者权限均为 `700`，`.env` 为 `600`。

## 首次安装

```bash
npm ci --include=dev
cp .env.example .env   # 然后填入真实值，不要提交
npm run build
sudo systemctl enable --now ai-memo.service
```

`.env` 必填项：

- `APP_PASSWORD`：初始登录密码；网页改密后以数据库中的密码为准。
- `SESSION_SECRET`：至少 32 个字符的随机字符串，不能用模板占位值，否则服务拒绝启动。
- `BACKUP_ENCRYPTION_KEY`：加密备份密钥；丢失后历史加密快照无法恢复。

## 升级

```bash
sudo systemctl stop ai-memo.service
# 备份 data/ 与 .env
npm ci --include=dev
npm run build
sudo systemctl start ai-memo.service
systemctl status ai-memo.service
```

升级前先记录当前提交，便于回滚。

## 回滚

```bash
sudo systemctl stop ai-memo.service
git switch --detach <上一个可用提交>
# 恢复升级前的 data/ 与 .env
npm ci --include=dev
npm run build
sudo systemctl start ai-memo.service
```

注意：涉及数据库结构或敏感字段格式变更的版本，回滚代码时必须同时恢复对应的数据库备份，否则旧代码无法读取新格式数据。

## 备份与恢复

- 自动备份为加密 SQLite 快照，本地与云盘各保留最近若干份（份数可在网页设置中调整）。
- 立即备份：网页设置中的备份按钮。
- 手动导出：JSON（含原文）和 Markdown 压缩包，可用于迁移到其他实例。
- 恢复加密快照需要 `BACKUP_ENCRYPTION_KEY`，且必须用同版本或更新版本的应用解密。

恢复步骤：

```bash
sudo systemctl stop ai-memo.service
# 用应用提供的恢复流程解密快照，写回数据库文件
sudo systemctl start ai-memo.service
```

## 安全要点

- 服务不监听公网接口；如需公网访问，通过隧道或反向代理。
- 外部录入接口使用 Token 鉴权，Token 只以哈希形式保存，界面仅显示前缀；泄露时重新生成即可。
- 修改 AI 接口地址时必须同时重新填写 API Key。
- 如启用 Cloudflare Access，需要为外部录入接口单独放行或使用 Service Token，否则手机快捷方式会失效。
