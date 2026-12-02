import type { DatabaseSync } from 'node:sqlite';
import type { ServerConfig } from '../config.js';
import { withTransaction } from '../db/database.js';
import type { AuthUser } from '../middleware/auth.js';
import { hashPassword, newId, pickAvatarColor } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';
import { createLedgerWithDefaults } from './ledgerService.js';

export interface AdminBootstrapResult {
  created: boolean;
  username: string | null;
}

export function bootstrapDefaultAdmin(
  db: DatabaseSync,
  config: ServerConfig
): AdminBootstrapResult {
  const username = config.adminUsername;
  const password = config.adminPassword;

  if (!username || !password) {
    return { created: false, username: null };
  }

  if (!/^[a-z0-9._-]+$/i.test(username)) {
    throw new Error(`ADMIN_USERNAME contains unsupported characters: "${username}"`);
  }

  return withTransaction(db, () => {
    const existing = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(username) as { id: string } | undefined;

    if (existing) {
      return { created: false, username };
    }

    const userId = newId();
    const ts = nowIso();
    const displayName = config.adminDisplayName;
    const avatarColor = pickAvatarColor(username);
    const passwordHash = hashPassword(password);

    db.prepare(
      `INSERT INTO users (id, username, email, display_name, password_hash, avatar_color, is_admin, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, 1, ?, ?)`
    ).run(userId, username, displayName, passwordHash, avatarColor, ts, ts);

    const adminUser: AuthUser = {
      id: userId,
      username,
      email: null,
      displayName,
      avatarColor,
      isAdmin: true,
      createdAt: ts,
    };

    createLedgerWithDefaults(db, {
      name: '个人账本',
      type: 'personal',
      currency: 'CNY',
      description: '默认个人日常收支账本',
      user: adminUser,
      auditSummary: '系统初始化管理员账号并创建默认个人账本',
    });

    return { created: true, username };
  });
}
