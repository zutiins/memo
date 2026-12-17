/** S4：启动前拒绝不安全的会话密钥与模板占位配置。 */
export function validateStartupConfig(env = process.env) {
  if (!env.APP_PASSWORD) throw new Error('APP_PASSWORD 必须配置');
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET 必须配置');
  const placeholder = /please[-_ ]?replace|change[-_ ]?me|placeholder|your[-_ ]?(?:secret|password)|example/i;
  if (placeholder.test(String(env.APP_PASSWORD))) {
    throw new Error('APP_PASSWORD 不能使用模板占位值');
  }
  if (String(env.SESSION_SECRET).length < 32) {
    throw new Error('SESSION_SECRET 至少需要 32 个字符');
  }
  if (placeholder.test(String(env.SESSION_SECRET))) {
    throw new Error('SESSION_SECRET 不能使用模板占位值');
  }
}
