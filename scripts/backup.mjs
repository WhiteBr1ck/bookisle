#!/usr/bin/env node
/**
 * 簿屿 BookIsle — 本地数据目录热备份脚本（SQLite WAL 一致性快照 + 附件打包）
 *
 * 用法（本地部署）：
 *   node scripts/backup.mjs --data-dir ./data --out ./backups
 *
 * 说明：
 *   使用 Node 24 内置 `node:sqlite` 执行 `VACUUM INTO`，可在服务运行期间
 *   生成完整一致的单文件 SQLite 快照，无需停机，同时复制 uploads 附件目录。
 *   Docker 卷备份请参考 README.md 中的 docker run 归档命令。
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function parseArgs(argv) {
  const args = { dataDir: './data', outDir: './backups' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--data-dir' && argv[i + 1]) {
      args.dataDir = argv[++i];
    } else if (argv[i] === '--out' && argv[i + 1]) {
      args.outDir = argv[++i];
    }
  }
  return args;
}

function findSqliteFile(dataDir) {
  const candidates = ['bookisle.sqlite', 'bookisle.db', 'data.sqlite', 'app.db'];
  for (const name of candidates) {
    const full = path.join(dataDir, name);
    if (fs.existsSync(full)) return full;
  }
  const entries = fs.readdirSync(dataDir);
  const match = entries.find((f) => f.endsWith('.sqlite') || f.endsWith('.db'));
  return match ? path.join(dataDir, match) : null;
}

function main() {
  const { dataDir, outDir } = parseArgs(process.argv.slice(2));
  const resolvedDataDir = path.resolve(dataDir);
  if (!fs.existsSync(resolvedDataDir)) {
    console.error(`[backup] Data directory not found: ${resolvedDataDir}`);
    process.exit(1);
  }

  const dbPath = findSqliteFile(resolvedDataDir);
  if (!dbPath) {
    console.error(`[backup] No SQLite database file found in ${resolvedDataDir}`);
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotDir = path.resolve(outDir, `bookisle-backup-${stamp}`);
  fs.mkdirSync(snapshotDir, { recursive: true });

  const targetDb = path.join(snapshotDir, path.basename(dbPath));
  const escapedTarget = targetDb.replace(/'/g, "''");

  console.log(`[backup] Creating consistent SQLite snapshot from ${dbPath}...`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${escapedTarget}'`);
  } finally {
    db.close();
  }

  const uploadsSrc = path.join(resolvedDataDir, 'uploads');
  if (fs.existsSync(uploadsSrc)) {
    fs.cpSync(uploadsSrc, path.join(snapshotDir, 'uploads'), { recursive: true });
    console.log(`[backup] Copied uploads directory.`);
  }

  const secretSrc = path.join(resolvedDataDir, '.secret');
  if (fs.existsSync(secretSrc)) {
    fs.copyFileSync(secretSrc, path.join(snapshotDir, '.secret'));
  }

  console.log(`[backup] Done -> ${snapshotDir}`);
}

main();
