import type { DatabaseSync } from 'node:sqlite';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from '../config.js';
import { forbidden, notFound, unauthorized } from '../errors.js';
import { hashSessionToken } from '../utils/crypto.js';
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
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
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

export function createAuthGuards(db: DatabaseSync, config: ServerConfig) {
  function resolveAuth(req: FastifyRequest): void {
    req.authUser = null;
    req.authSessionId = null;
    req.ledgerContext = null;

    const rawToken = extractAuthToken(req);
    if (!rawToken) return;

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
