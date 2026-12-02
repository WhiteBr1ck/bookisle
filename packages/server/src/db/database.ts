import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './schema.js';

const txDepthMap = new WeakMap<DatabaseSync, number>();

export function openDatabase(dbPath: string): DatabaseSync {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepthMap.get(db) ?? 0;
  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE');
    txDepthMap.set(db, 1);
    try {
      const result = fn();
      db.exec('COMMIT');
      txDepthMap.set(db, 0);
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } finally {
        txDepthMap.set(db, 0);
      }
      throw err;
    }
  }

  const sp = `sp_${depth}`;
  db.exec(`SAVEPOINT ${sp}`);
  txDepthMap.set(db, depth + 1);
  try {
    const result = fn();
    db.exec(`RELEASE SAVEPOINT ${sp}`);
    txDepthMap.set(db, depth);
    return result;
  } catch (err) {
    try {
      db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
      db.exec(`RELEASE SAVEPOINT ${sp}`);
    } finally {
      txDepthMap.set(db, depth);
    }
    throw err;
  }
}
