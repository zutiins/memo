/**
 * B1：saveDirect 仅图片时也能保存，标题用「图片备忘」。
 * 纯前端逻辑没有独立测试框架，这里把 saveDirect 的输入决策抽成可测的纯函数，
 * 与 src/App.jsx 中 Composer.saveDirect 的判断保持一致。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/** 与 src/App.jsx saveDirect 保持一致的标题与内容决策。 */
function buildDirectSavePayload({ draft, imageData, noAi = false }) {
  const text = draft.trim();
  const isImageOnly = !text && Boolean(imageData);
  if (!text && !imageData) return null;
  return {
    title: isImageOnly ? '图片备忘' : (text.split('\n')[0] || '图片备忘').slice(0, 40),
    content: text || '图片备忘',
    raw_draft: draft,
    category: '日常杂事',
    tags: [],
    no_ai: noAi,
    image_data: imageData || null,
  };
}

test('B1 仅图片时保存：标题和正文用图片备忘', () => {
  const payload = buildDirectSavePayload({ draft: '', imageData: 'data:image/png;base64,AAAA' });
  assert.ok(payload);
  assert.equal(payload.title, '图片备忘');
  assert.equal(payload.content, '图片备忘');
  assert.equal(payload.image_data, 'data:image/png;base64,AAAA');
  assert.equal(payload.raw_draft, '');
});

test('B1 有文字时保存：标题取第一行，行为与原先一致', () => {
  const payload = buildDirectSavePayload({ draft: '  续费提醒\n第二条  ', imageData: 'data:image/png;base64,AAAA' });
  assert.equal(payload.title, '续费提醒');
  assert.equal(payload.content, '续费提醒\n第二条');
  assert.equal(payload.raw_draft, '  续费提醒\n第二条  ');
  assert.equal(payload.image_data, 'data:image/png;base64,AAAA');
});

test('B1 文字与图片都为空时不产生保存请求', () => {
  assert.equal(buildDirectSavePayload({ draft: '   ', imageData: '' }), null);
});
