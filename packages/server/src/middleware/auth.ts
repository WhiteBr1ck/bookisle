import type { DatabaseSync } from 'node:sqlite';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from '../config.js';
import { forbidden, notFound, unauthorized } from '../errors.js';
import { hashApiKey, hashSessionToken, verifyPassword } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

export const SESSION_COOKIE_NAME = 'bookisle_session';

export type MemberRole = 'owner' | 'admin' | 'editor' | 'viewer';

export const ROLE_RANK: Record<MemberRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  displayName: string;
  avatarColor: string;
  isAdmin: boolean;
  createdAt: string;
}

export interface LedgerContextMember {
  id: string;
  ledgerId: string;
  userId: string | null;
  displayName: string;
  role: MemberRole;
  isVirtual: boolean;
  avatarColor: string;
  status: string;
}

export interface LedgerContext {
  ledger: {
    id: string;
    name: string;
    type: string;
    currency: string;
    description: string;
    icon: string;
    createdByUserId: string;
    createdAt: string;
    updatedAt: string;
  };
  member: LedgerContextMember;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthUser | null;
    authSessionId: string | null;
    ledgerContext: LedgerContext | null;
  }
}

interface SessionLookupRow {
  session_id: string;
  expires_at: string;
  user_id: string;
  username: string;
  email: string | null;
  display_name: string;
  avatar_color: string;
  is_admin: number;
  user_created_at: string;
}

interface ApiKeyLookupRow {
  key_id: string;
  user_id: string;
  username: string;
  email: string | null;
  display_name: string;
  avatar_color: string;
  is_admin: number;
  user_created_at: string;
}

interface BasicUserRow {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  password_hash: string;
  avatar_color: string;
  is_admin: number;
  created_at: string;
}

interface LedgerRow {
  id: string;
  name: string;
  type: string;
  currency: string;
  description: string;
  icon: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
}

interface MemberRow {
  id: string;
  ledger_id: string;
  user_id: string | null;
  display_name: string;
  role: MemberRole;
  is_virtual: number;
  avatar_color: string;
  status: string;
}

export function extractAuthToken(req: FastifyRequest): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }

  const query = req.query as Record<string, unknown> | undefined;
  if (query && typeof query.token === 'string' && query.token.trim()) {
    return query.token.trim();
  }

  return null;
}

function resolveApiKey(db: DatabaseSync, rawKey: string): AuthUser | null {
  const keyHash = hashApiKey(rawKey);
  const row = db
    .prepare(
      `SELECT k.id AS key_id,
              u.id AS user_id, u.username, u.email, u.display_name, u.avatar_color, u.is_admin, u.created_at AS user_created_at
       FROM user_api_keys k
       INNER JOIN users u ON u.id = k.user_id
       WHERE k.key_hash = ? AND k.revoked = 0`
    )
    .get(keyHash) as unknown as ApiKeyLookupRow | undefined;

  if (!row) return null;

  try {
    db.prepare('UPDATE user_api_keys SET last_used_at = ? WHERE id = ?').run(nowIso(), row.key_id);
  } catch {
    // Non-fatal metadata update
  }

  return {
    id: row.user_id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    isAdmin: Boolean(row.is_admin),
    createdAt: row.user_created_at,
  };
}

function resolveBasicAuth(db: DatabaseSync, encoded: string): AuthUser | null {
  if (!encoded) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return null;
  }

  const colonIdx = decoded.indexOf(':');
  if (colonIdx <= 0) return null;

  const rawIdentifier = decoded.slice(0, colonIdx).trim().toLowerCase();
  const password = decoded.slice(colonIdx + 1);
  if (!rawIdentifier || !password) return null;

  const row = db
    .prepare(
      `SELECT id, username, email, display_name, password_hash, avatar_color, is_admin, created_at
       FROM users
       WHERE username = ? OR email = ?`
    )
    .get(rawIdentifier, rawIdentifier) as unknown as BasicUserRow | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    isAdmin: Boolean(row.is_admin),
    createdAt: row.created_at,
  };
}

export function createAuthGuards(db: DatabaseSync, config: ServerConfig) {
  function resolveAuth(req: FastifyRequest): void {
    req.authUser = null;
    req.authSessionId = null;
    req.ledgerContext = null;

    // 1. Dedicated X-API-Key header
    const xApiKeyHeader = req.headers['x-api-key'];
    const rawXApiKey = Array.isArray(xApiKeyHeader) ? xApiKeyHeader[0] : xApiKeyHeader;
    if (typeof rawXApiKey === 'string' && rawXApiKey.trim()) {
      req.authUser = resolveApiKey(db, rawXApiKey.trim());
      return;
    }

    // 2. Authorization header (Basic or Bearer)
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.trim()) {
      if (/^Basic\s+/i.test(authHeader)) {
        const encoded = authHeader.replace(/^Basic\s+/i, '').trim();
        req.authUser = resolveBasicAuth(db, encoded);
        return;
      }

      if (/^Bearer\s+/i.test(authHeader)) {
        const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (bearerToken.startsWith('bk_')) {
          req.authUser = resolveApiKey(db, bearerToken);
          return;
        }
        if (bearerToken) {
          resolveSessionToken(req, bearerToken);
          return;
        }
      }
    }

    // 3. Session cookie or query ?token= (for SSE / API key fallback)
    const rawToken = extractAuthToken(req);
    if (!rawToken) return;

    if (rawToken.startsWith('bk_')) {
      req.authUser = resolveApiKey(db, rawToken);
      return;
    }

    resolveSessionToken(req, rawToken);
  }

  function resolveSessionToken(req: FastifyRequest, rawToken: string): void {
    const tokenHash = hashSessionToken(rawToken, config.sessionSecret);
    const row = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at,
                u.id AS user_id, u.username, u.email, u.display_name, u.avatar_color, u.is_admin, u.created_at AS user_created_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as unknown as SessionLookupRow | undefined;

    if (!row) return;

    if (row.expires_at <= nowIso()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
      return;
    }

    req.authSessionId = row.session_id;
    req.authUser = {
      id: row.user_id,
      username: row.username,
      email: row.email,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      isAdmin: Boolean(row.is_admin),
      createdAt: row.user_created_at,
    };
  }

  async function requireAuth(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    if (!req.authUser) {
      throw unauthorized();
    }
  }

  function requireLedgerRole(minRole: MemberRole = 'viewer') {
    return async function ledgerRolePreHandler(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
      if (!req.authUser) {
        throw unauthorized();
      }
      const params = req.params as { id?: string } | undefined;
      const ledgerId = params?.id;
      if (!ledgerId) {
        throw notFound('账本不存在');
      }

      const ledgerRow = db
        .prepare(
          `SELECT id, name, type, currency, description, icon, created_by_user_id, created_at, updated_at
           FROM ledgers WHERE id = ?`
        )
        .get(ledgerId) as unknown as LedgerRow | undefined;

      if (!ledgerRow) {
        throw notFound('账本不存在');
      }

      const memberRow = db
        .prepare(
          `SELECT id, ledger_id, user_id, display_name, role, is_virtual, avatar_color, status
           FROM ledger_members
           WHERE ledger_id = ? AND user_id = ? AND status = 'active'`
        )
        .get(ledgerId, req.authUser.id) as unknown as MemberRow | undefined;

      if (!memberRow) {
        throw forbidden('您不是该账本的成员，无权访问');
      }

      if (ROLE_RANK[memberRow.role] < ROLE_RANK[minRole]) {
        throw forbidden(`需要 ${minRole} 及以上权限才能执行此操作`);
      }

      req.ledgerContext = {
        ledger: {
          id: ledgerRow.id,
          name: ledgerRow.name,
          type: ledgerRow.type,
          currency: ledgerRow.currency,
          description: ledgerRow.description,
          icon: ledgerRow.icon,
          createdByUserId: ledgerRow.created_by_user_id,
          createdAt: ledgerRow.created_at,
          updatedAt: ledgerRow.updated_at,
        },
        member: {
          id: memberRow.id,
          ledgerId: memberRow.ledger_id,
          userId: memberRow.user_id,
          displayName: memberRow.display_name,
          role: memberRow.role,
          isVirtual: Boolean(memberRow.is_virtual),
          avatarColor: memberRow.avatar_color,
          status: memberRow.status,
        },
      };
    };
  }

  return {
    resolveAuth,
    requireAuth,
    requireLedgerRole,
  };
}

export function setSessionCookie(reply: FastifyReply, token: string, config: ServerConfig): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: ServerConfig): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
}
