import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { withTransaction } from '../db/database.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../errors.js';
import {
  clearSessionCookie,
  setSessionCookie,
  type AuthUser,
} from '../middleware/auth.js';
import { createLedgerWithDefaults, getLedgerMemberById } from '../services/ledgerService.js';
import type { SSEHub } from '../services/sseHub.js';
import {
  generateApiKey,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  newId,
  pickAvatarColor,
  verifyPassword,
} from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

const registerSchema = z
  .object({
    username: z.string().trim().min(2, '用户名至少 2 个字符').max(64).optional(),
    email: z.string().trim().email('邮箱格式不正确').max(120).optional(),
    displayName: z.string().trim().min(1, '昵称不能为空').max(64).optional(),
    password: z.string().min(6, '密码至少 6 位').max(128),
  })
  .refine((data) => Boolean(data.username || data.email), {
    message: '请提供用户名或邮箱',
  });

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    password: z.string().min(1, '请输入密码'),
  })
  .refine((data) => Boolean(data.identifier || data.username || data.email), {
    message: '请输入用户名或邮箱',
  });

const updateProfileSchema = z
  .object({
    username: z.string().trim().min(3, '用户 ID 长度需在 3 到 64 个字符之间').max(64, '用户 ID 长度需在 3 到 64 个字符之间').optional(),
    displayName: z.string().trim().min(1, '显示名称不能为空').max(64, '显示名称最多 64 个字符').optional(),
  })
  .refine((data) => data.username !== undefined || data.displayName !== undefined, {
    message: '请提供要更新的用户 ID 或显示名称',
  });

const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
  newPassword: z.string().min(6, '新密码至少 6 位').max(128, '新密码长度不能超过 128 位'),
});

const createApiKeySchema = z.object({
  name: z.string().trim().max(64, '密钥名称最多 64 个字符').optional(),
});

interface ApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked: number;
  created_at: string;
}

interface UserRow {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  password_hash: string;
  avatar_color: string;
  is_admin: number;
  created_at: string;
}

function createSession(
  db: DatabaseSync,
  userId: string,
  config: ServerConfig
): { token: string; sessionId: string; expiresAt: string } {
  const sessionId = newId();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token, config.sessionSecret);
  const now = new Date();
  const expires = new Date(now.getTime() + config.sessionTtlDays * 24 * 60 * 60 * 1000);
  const ts = now.toISOString();
  const expiresAt = expires.toISOString();

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(sessionId, userId, tokenHash, expiresAt, ts, ts);

  return { token, sessionId, expiresAt };
}

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: ServerConfig,
  sseHub: SSEHub,
  guards: { requireAuth: (req: any, reply: any) => Promise<void> }
): void {
  app.get('/api/auth/config', async () => {
    return {
      allowRegistration: config.allowRegistration,
    };
  });

  app.post('/api/auth/register', async (req, reply) => {
    if (!config.allowRegistration) {
      throw forbidden('当前系统已关闭注册', 'REGISTRATION_DISABLED');
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '注册信息有误', 'VALIDATION_ERROR', parsed.error.issues);
    }

    const emailNorm = parsed.data.email ? parsed.data.email.toLowerCase() : null;
    const usernameNorm = (parsed.data.username ?? emailNorm!.split('@')[0]).toLowerCase();
    const displayName = parsed.data.displayName?.trim() || parsed.data.username?.trim() || usernameNorm;

    if (!/^[a-z0-9._-]+$/i.test(usernameNorm)) {
      throw badRequest('用户名仅支持字母、数字、点、下划线和连字符');
    }

    const existingUsername = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(usernameNorm) as { id: string } | undefined;
    if (existingUsername) {
      throw conflict('该用户名已被注册', 'USERNAME_TAKEN');
    }

    if (emailNorm) {
      const existingEmail = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(emailNorm) as { id: string } | undefined;
      if (existingEmail) {
        throw conflict('该邮箱已被注册', 'EMAIL_TAKEN');
      }
    }

    const passwordHash = hashPassword(parsed.data.password);
    const userId = newId();
    const ts = nowIso();
    const avatarColor = pickAvatarColor(usernameNorm);

    const { user, defaultLedger, token } = withTransaction(db, () => {
      db.prepare(
        `INSERT INTO users (id, username, email, display_name, password_hash, avatar_color, is_admin, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(userId, usernameNorm, emailNorm, displayName, passwordHash, avatarColor, ts, ts);

      const createdUser: AuthUser = {
        id: userId,
        username: usernameNorm,
        email: emailNorm,
        displayName,
        avatarColor,
        isAdmin: false,
        createdAt: ts,
      };

      const { ledger } = createLedgerWithDefaults(db, {
        name: '个人账本',
        type: 'personal',
        currency: 'CNY',
        description: '默认个人日常收支账本',
        user: createdUser,
        auditSummary: '注册并自动初始化默认个人账本',
      });

      const session = createSession(db, userId, config);
      return { user: createdUser, defaultLedger: ledger, token: session.token };
    });

    setSessionCookie(reply, token, config);
    return reply.status(201).send({
      user,
      token,
      defaultLedger,
    });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '登录参数有误', 'VALIDATION_ERROR');
    }

    const rawIdentifier = (parsed.data.identifier ?? parsed.data.username ?? parsed.data.email ?? '').trim().toLowerCase();
    const row = db
      .prepare(
        `SELECT id, username, email, display_name, password_hash, avatar_color, is_admin, created_at
         FROM users
         WHERE username = ? OR email = ?`
      )
      .get(rawIdentifier, rawIdentifier) as unknown as UserRow | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      throw unauthorized('用户名或密码错误', 'INVALID_CREDENTIALS');
    }

    const session = withTransaction(db, () => createSession(db, row.id, config));
    setSessionCookie(reply, session.token, config);

    const user: AuthUser = {
      id: row.id,
      username: row.username,
      email: row.email,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      isAdmin: Boolean(row.is_admin),
      createdAt: row.created_at,
    };

    return {
      user,
      token: session.token,
    };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.authSessionId) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(req.authSessionId);
    }
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: [guards.requireAuth] }, async (req) => {
    return {
      user: req.authUser,
    };
  });

  app.patch('/api/auth/profile', { preHandler: [guards.requireAuth] }, async (req) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '个人资料参数有误', 'VALIDATION_ERROR', parsed.error.issues);
    }

    const currentUser = req.authUser!;
    let nextUsername = currentUser.username;
    if (parsed.data.username !== undefined) {
      const normalized = parsed.data.username.trim().toLowerCase();
      if (/\s/.test(normalized) || !/^[a-z0-9._-]+$/i.test(normalized)) {
        throw badRequest('用户 ID 不可包含空格，仅支持字母、数字、点、下划线和连字符', 'INVALID_USERNAME');
      }
      nextUsername = normalized;
    }

    const nextDisplayName =
      parsed.data.displayName !== undefined ? parsed.data.displayName.trim() : currentUser.displayName;

    const displayNameChanged = nextDisplayName !== currentUser.displayName;
    const usernameChanged = nextUsername !== currentUser.username;
    const ts = nowIso();

    const { updatedUser, affectedMembers } = withTransaction(db, () => {
      if (usernameChanged) {
        const dup = db
          .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
          .get(nextUsername, currentUser.id) as { id: string } | undefined;
        if (dup) {
          throw conflict('该用户 ID 已被占用', 'USERNAME_TAKEN');
        }
      }

      db.prepare(
        `UPDATE users SET username = ?, display_name = ?, updated_at = ? WHERE id = ?`
      ).run(nextUsername, nextDisplayName, ts, currentUser.id);

      const syncedMembers: Array<{ ledgerId: string; memberId: string }> = [];
      if (displayNameChanged) {
        const memberRows = db
          .prepare('SELECT id, ledger_id FROM ledger_members WHERE user_id = ?')
          .all(currentUser.id) as Array<{ id: string; ledger_id: string }>;

        db.prepare(
          `UPDATE ledger_members SET display_name = ?, updated_at = ? WHERE user_id = ?`
        ).run(nextDisplayName, ts, currentUser.id);

        for (const m of memberRows) {
          syncedMembers.push({ ledgerId: m.ledger_id, memberId: m.id });
        }
      }

      const row = db
        .prepare(
          `SELECT id, username, email, display_name, avatar_color, is_admin, created_at
           FROM users WHERE id = ?`
        )
        .get(currentUser.id) as unknown as Omit<UserRow, 'password_hash'> | undefined;

      if (!row) {
        throw notFound('用户不存在');
      }

      const userDto: AuthUser = {
        id: row.id,
        username: row.username,
        email: row.email,
        displayName: row.display_name,
        avatarColor: row.avatar_color,
        isAdmin: Boolean(row.is_admin),
        createdAt: row.created_at,
      };

      return { updatedUser: userDto, affectedMembers: syncedMembers };
    });

    for (const ref of affectedMembers) {
      const member = getLedgerMemberById(db, ref.ledgerId, ref.memberId);
      if (member) {
        sseHub.broadcast(ref.ledgerId, 'member.updated', { member }, currentUser.id);
      }
    }

    return { user: updatedUser };
  });

  app.post('/api/auth/password', { preHandler: [guards.requireAuth] }, async (req) => {
    const parsed = updatePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '密码参数有误', 'VALIDATION_ERROR', parsed.error.issues);
    }

    const currentUser = req.authUser!;
    const row = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(currentUser.id) as { password_hash: string } | undefined;

    if (!row) {
      throw notFound('用户不存在');
    }

    if (!verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      throw badRequest('当前密码不正确', 'INVALID_CURRENT_PASSWORD');
    }

    const newHash = hashPassword(parsed.data.newPassword);
    const ts = nowIso();

    withTransaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        newHash,
        ts,
        currentUser.id
      );
    });

    return { ok: true };
  });

  // === Personal Revocable API Keys ===
  app.get('/api/auth/api-keys', { preHandler: [guards.requireAuth] }, async (req) => {
    const rows = db
      .prepare(
        `SELECT id, user_id, name, key_prefix, last_used_at, revoked, created_at
         FROM user_api_keys
         WHERE user_id = ? AND revoked = 0
         ORDER BY created_at DESC, rowid DESC`
      )
      .all(req.authUser!.id) as unknown as ApiKeyRow[];

    return {
      apiKeys: rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        lastUsedAt: r.last_used_at,
        createdAt: r.created_at,
      })),
    };
  });

  app.post('/api/auth/api-keys', { preHandler: [guards.requireAuth] }, async (req, reply) => {
    const parsed = createApiKeySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '密钥参数有误', 'VALIDATION_ERROR');
    }

    const name = parsed.data.name?.trim() || 'AI 助手';
    const keyId = newId();
    const { secret, keyPrefix, keyHash } = generateApiKey();
    const ts = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO user_api_keys (id, user_id, name, key_prefix, key_hash, last_used_at, revoked, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 0, ?)`
      ).run(keyId, req.authUser!.id, name, keyPrefix, keyHash, ts);
    });

    return reply.status(201).send({
      apiKey: {
        id: keyId,
        name,
        keyPrefix,
        lastUsedAt: null,
        createdAt: ts,
      },
      secret,
    });
  });

  app.delete('/api/auth/api-keys/:keyId', { preHandler: [guards.requireAuth] }, async (req) => {
    const { keyId } = req.params as { keyId: string };
    const existing = db
      .prepare('SELECT id FROM user_api_keys WHERE id = ? AND user_id = ? AND revoked = 0')
      .get(keyId, req.authUser!.id) as { id: string } | undefined;

    if (!existing) {
      throw notFound('API 密钥不存在或已吊销');
    }

    withTransaction(db, () => {
      db.prepare('UPDATE user_api_keys SET revoked = 1 WHERE id = ? AND user_id = ?').run(
        keyId,
        req.authUser!.id
      );
    });

    return { ok: true, id: keyId };
  });
}
