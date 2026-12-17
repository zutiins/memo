import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoToEditState, buildEditPayload } from '../src/edit-state.js';

/**
 * B2：编辑改为独立弹窗，与随手记草稿分开。
 * 被测函数与 src/EditDialog.jsx 共用 src/edit-state.js，避免测试里复制一份实现。
 */

test('B2 编辑表单带上全部可改字段', () => {
  const memo = {
    id: 'm1', title: '标题', content: '- 正文', raw_draft: '原始草稿',
    category: '账号上下文', tags: ['a', 'b'], remind_at: '2026-03-01 09:00',
    image_data: 'data:image/png;base64,AAAA', no_ai: 1,
  };
  assert.deepEqual(memoToEditState(memo), {
    title: '标题', content: '- 正文', raw_draft: '原始草稿', category: '账号上下文',
    tags: ['a', 'b'], remind_at: '2026-03-01 09:00',
    image_data: 'data:image/png;base64,AAAA', no_ai: true,
  });
});

test('B2 未更换图片时保存不清空图片', () => {
  const payload = buildEditPayload(memoToEditState({
    title: 't', content: 'c', category: '日常杂事', tags: [],
    image_data: 'data:image/png;base64,AAAA', no_ai: 0,
  }));
  assert.equal(payload.image_data, 'data:image/png;base64,AAAA');
});

test('B2 空提醒与空标签按空值提交', () => {
  const payload = buildEditPayload({
    title: '  t  ', content: 'c', raw_draft: '', category: '未知分类',
    tags: [' a ', '', 'b'], remind_at: '', image_data: '', no_ai: false,
  });
  assert.equal(payload.title, 't');
  assert.equal(payload.category, '日常杂事');
  assert.deepEqual(payload.tags, ['a', 'b']);
  assert.equal(payload.remind_at, null);
  assert.equal(payload.image_data, null);
  assert.equal(payload.no_ai, 0);
});

test('B2 没有选中备忘时不生成编辑状态', () => {
  assert.equal(memoToEditState(null), null);
});
