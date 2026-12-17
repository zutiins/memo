// B10：统一处理备忘操作的成功和失败，便于独立测试。
export async function runMemoAction(action, { onSuccess, onError }, successMessage = '') {
  try {
    await action();
    onSuccess?.(successMessage);
    return true;
  } catch (error) {
    onError?.(error?.message || '操作失败，请稍后重试');
    return false;
  }
}
