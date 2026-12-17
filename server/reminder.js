/** 提醒推送：走 OpenClaw 消息通道（已验证可送达 Telegram），并兼容通用 JSON Webhook、Bark。 */
import { execFile } from 'node:child_process';
import { db, getSetting, shanghaiNow } from './db.js';

function normalizeUrl(url) {
  return String(url || '').trim();
}

function buildText(title, content) {
  const lines = String(content || '')
    .split('\n')
    .map((line) => line.replace(/^[-*>\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 4);
  const summary = lines.join('\n');
  return summary ? `⏰ ${title}\n${summary}` : `⏰ ${title}`;
}

export function getReminderConfig() {
  return {
    webhookUrl: getSetting('reminder_webhook_url', process.env.REMINDER_WEBHOOK_URL || ''),
    telegramEnabled: getSetting('reminder_telegram_enabled', process.env.REMINDER_TELEGRAM_ENABLED || 'false') === 'true',
    telegramChatId: getSetting('reminder_telegram_chat_id', process.env.REMINDER_TELEGRAM_CHAT_ID || ''),
  };
}

/** 通过 OpenClaw CLI 投递 Telegram，成功以返回的 messageId 为证。 */
function sendViaOpenClaw(chatId, text) {
  return new Promise((resolve, reject) => {
    execFile(
      'openclaw',
      ['message', 'send', '--channel', 'telegram', '--target', String(chatId), '--message', text, '--json'],
      { timeout: 60000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(`Telegram 投递失败：${(stderr || error.message).slice(0, 200)}`));
        const match = String(stdout).match(/"messageId"\s*:\s*"?([^",}]+)"?/);
        if (match) return resolve(match[1].trim());
        const okLine = String(stdout).split('\n').find((line) => line.includes('"ok"'));
        if (okLine && /true/.test(okLine)) return resolve('');
        reject(new Error('Telegram 投递未返回 messageId'));
      },
    );
  });
}

function buildRequest(webhookUrl, title, content) {
  const url = normalizeUrl(webhookUrl);
  const text = buildText(title, content);
  if (/bark|day\.app/i.test(url)) {
    const base = url.endsWith('/') ? url.slice(0, -1) : url;
    return { url: `${base}/${encodeURIComponent(title)}/${encodeURIComponent(text)}`, body: null };
  }
  return { url, body: { title, content, text } };
}

/** 发送一条提醒，返回送达凭证。Telegram 通道优先。 */
export async function sendReminder(title, content) {
  const { webhookUrl, telegramEnabled, telegramChatId } = getReminderConfig();
  const text = buildText(title, content);

  if (telegramEnabled) {
    if (!telegramChatId) throw new Error('请先配置 Telegram Chat ID');
    const messageId = await sendViaOpenClaw(telegramChatId, text);
    return { channel: 'telegram', messageId };
  }

  if (!webhookUrl) throw new Error('请先在设置中配置提醒推送方式');
  // 直连 Telegram Bot API 在本机不可用，明确提示走 Telegram 通道
  if (/^https:\/\/api\.telegram\.org\/bot/i.test(webhookUrl)) {
    throw new Error('本服务器无法直连 api.telegram.org，请改用 Telegram 提醒通道');
  }
  const { url, body } = buildRequest(webhookUrl, title, content);
  const response = await fetch(url, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`推送失败：HTTP ${response.status}`);
  return { channel: 'webhook', messageId: '' };
}

/** 检查到期提醒并推送；成功后标记 reminded_at 避免重复。
 *
 * B7：加运行中标记（inFlight）。定时器每 60s 触发一次，但推送可能很慢
 * （Telegram/OpenClaw 最长 60s），若上一轮还没跑完，新一轮进来会重复发送。
 * 现在一轮未完成时直接跳过本轮，保证一条到期提醒在推送成功前只发一次。
 *
 * 可注入 send/now/intervalMs 便于测试（慢推送只发一次）。
 */
export function startReminderLoop(options = {}) {
  const send = options.send || sendReminder;
  const now = options.now || shanghaiNow;
  const intervalMs = options.intervalMs || 60_000;
  const stmtDue = db.prepare(`
    SELECT id, title, content FROM memos
    WHERE remind_at IS NOT NULL AND reminded_at IS NULL AND is_archived = 0
      AND remind_at <= ?
    ORDER BY remind_at ASC LIMIT 20
  `);
  const stmtMark = db.prepare('UPDATE memos SET reminded_at = ? WHERE id = ?');
  let inFlight = false;

  async function tick() {
    if (inFlight) return; // 上一轮慢推送尚未完成，跳过本轮避免重复发送
    inFlight = true;
    try {
      const due = stmtDue.all(now());
      for (const memo of due) {
        try {
          await send(memo.title, memo.content);
          stmtMark.run(now(), memo.id);
        } catch (error) {
          console.error('[reminder] 推送失败，下个周期重试：', error.message);
        }
      }
    } catch (error) {
      console.error('[reminder] 检查失败：', error.message);
    } finally {
      inFlight = false;
    }
  }

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  timer.tick = tick;
  return timer;
}
