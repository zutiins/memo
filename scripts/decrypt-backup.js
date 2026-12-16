#!/usr/bin/env node
/** Decrypt an AI Memo .sqlite.enc backup into a local SQLite file. */
import fs from 'node:fs';
import path from 'node:path';
import { decryptBackup } from '../server/backup.js';

const [input, output] = process.argv.slice(2);
const key = process.env.BACKUP_ENCRYPTION_KEY;
if (!input || !output) {
  console.error('用法: BACKUP_ENCRYPTION_KEY=<64位十六进制密钥> node scripts/decrypt-backup.js <input.sqlite.enc> <output.sqlite>');
  process.exit(64);
}
if (path.resolve(input) === path.resolve(output)) {
  console.error('输出路径不能覆盖加密备份文件');
  process.exit(64);
}
try {
  fs.writeFileSync(output, decryptBackup(fs.readFileSync(input), key), { mode: 0o600, flag: 'wx' });
  console.log(`已解密至 ${output}`);
} catch (error) {
  console.error(`解密失败：${error.message}`);
  process.exit(1);
}
