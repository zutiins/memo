import { getSetting, shanghaiNow } from './db.js';

export const DEFAULT_SYSTEM_PROMPT = `你是一个严谨的中文备忘录整理助手。请保留原始信息，不得虚构账号、邮箱、日期、金额、续费信息或提醒时间。严格返回 JSON 对象，字段为 title、content、category、tags、remind_at。category 只能是“账号上下文”或“日常杂事”，tags 为 2 到 4 个简短关键词，content 使用 Markdown 列表。若原文或图片中包含明确的到期、续费、预约或截止时间，将 remind_at 转换为 YYYY-MM-DD HH:mm；若日期或时间不明确、或不存在此类信息，remind_at 必须为 null。`;

function normalizeRemindAt(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return null;
  const parsed = new Date(text.replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? null : text;
}

function parseJsonContent(content) {
  const clean = String(content || '').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(clean);
  return {
    title: String(parsed.title || '').trim(),
    content: String(parsed.content || '').trim(),
    category: parsed.category === '账号上下文' ? '账号上下文' : '日常杂事',
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).map((tag) => tag.trim()).filter(Boolean).slice(0, 4) : [],
    remind_at: normalizeRemindAt(parsed.remind_at),
  };
}

export function getAiConfig() {
  return {
    baseUrl: getSetting('ai_base_url', process.env.AI_BASE_URL || ''),
    apiKey: getSetting('ai_api_key', process.env.AI_API_KEY || ''),
    model: getSetting('ai_model', process.env.AI_MODEL || ''),
    systemPrompt: getSetting('ai_system_prompt', DEFAULT_SYSTEM_PROMPT),
  };
}

export async function chatCompletion(messages, options = {}) {
  const config = getAiConfig();
  if (!config.baseUrl || !config.apiKey || !config.model) throw new Error('请先在设置中完成 AI 接口配置');
  const endpoint = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: options.temperature ?? 0.2,
      response_format: options.json ? { type: 'json_object' } : undefined,
    }),
    signal: AbortSignal.timeout(options.timeout || 60000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || `AI 接口请求失败：HTTP ${response.status}`);
  return body?.choices?.[0]?.message?.content || '';
}

export async function polishDraft(rawDraft, instruction = '', imageData = '') {
  const config = getAiConfig();
  const prompt = `${instruction ? `微调要求：${instruction}\n\n` : ''}当前时间：${shanghaiNow()}（Asia/Shanghai）\n原始草稿：\n${rawDraft || '请识别图片中的关键信息'}`;
  const userContent = imageData
    ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: imageData } },
      ]
    : prompt;

  let content;
  try {
    content = await chatCompletion([
      { role: 'system', content: config.systemPrompt },
      { role: 'user', content: userContent },
    ], { json: true, timeout: imageData ? 90000 : 60000 });
  } catch (error) {
    if (imageData) {
      const wrapped = new Error(`图片识别失败：${error.message}。请在设置中切换支持 Vision 的模型后重试。`);
      wrapped.cause = error;
      throw wrapped;
    }
    throw error;
  }
  return parseJsonContent(content);
}
