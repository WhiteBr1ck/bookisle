import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { Attachment, MemberRole } from '@bookisle/core';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { withTransaction } from '../db/database.js';
import { badRequest, notFound, payloadTooLarge } from '../errors.js';
import { recordAuditLog } from '../services/audit.js';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_ATTACHMENT_MIMES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

const jsonUploadSchema = z.object({
  filename: z.string().trim().min(1).max(180).optional(),
  fileName: z.string().trim().min(1).max(180).optional(),
  mimeType: z.string().trim().min(1),
  dataBase64: z.string().min(1, '缺少文件内容'),
  transactionId: z.string().trim().min(1).nullable().optional(),
});

interface AttachmentRow {
  id: string;
  ledger_id: string;
  transaction_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  storage_rel_path: string;
  created_by_user_id: string;
  created_at: string;
}

function sanitizeFilename(raw: string, ext: string): string {
  const base = path.basename(raw).replace(/[\r\n\0<>:"/\\|?*]+/g, '_').trim();
  if (!base) {
    return `attachment.${ext}`;
  }
  return base.slice(0, 160);
}

function resolveSafeUploadPath(uploadsDir: string, relPath: string): string {
  const root = path.resolve(uploadsDir);
  const full = path.resolve(root, relPath);
  if (!full.startsWith(root + path.sep)) {
    throw badRequest('非法文件路径', 'INVALID_PATH');
  }
  return full;
}

function mapAttachmentRow(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    transactionId: row.transaction_id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    createdBy: row.created_by_user_id,
    createdAt: row.created_at,
    url: `/api/ledgers/${row.ledger_id}/attachments/${row.id}`,
  };
}

export function registerAttachmentRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  config: ServerConfig,
  guards: {
    requireLedgerRole: (role?: MemberRole) => (req: any, reply: any) => Promise<void>;
  }
): void {
  // List attachments in ledger
  app.get(
    '/api/ledgers/:id/attachments',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const query = req.query as { transactionId?: string };
      const rows = query.transactionId
        ? (db
            .prepare(
              `SELECT * FROM attachments WHERE ledger_id = ? AND transaction_id = ? ORDER BY created_at DESC`
            )
            .all(ledgerId, query.transactionId) as unknown as AttachmentRow[])
        : (db
            .prepare('SELECT * FROM attachments WHERE ledger_id = ? ORDER BY created_at DESC')
            .all(ledgerId) as unknown as AttachmentRow[]);

      return { attachments: rows.map(mapAttachmentRow) };
    }
  );

  // Upload attachment (supports base64 JSON OR raw binary with allowed Content-Type)
  app.post(
    '/api/ledgers/:id/attachments',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req, reply) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;

      let mimeType: string;
      let rawBuffer: Buffer;
      let rawFilename: string;
      let transactionId: string | null = null;

      if (Buffer.isBuffer(req.body)) {
        const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        mimeType = contentType;
        rawBuffer = req.body;
        const query = req.query as { filename?: string; fileName?: string; transactionId?: string };
        const headerName = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : undefined;
        let decodedHeaderName: string | undefined;
        if (headerName) {
          try {
            decodedHeaderName = decodeURIComponent(headerName);
          } catch {
            decodedHeaderName = headerName;
          }
        }
        rawFilename = decodedHeaderName || query.filename || query.fileName || 'upload';
        transactionId = query.transactionId || null;
      } else {
        const parsed = jsonUploadSchema.safeParse(req.body);
        if (!parsed.success) {
          throw badRequest(parsed.error.issues[0]?.message ?? '附件上传参数有误', 'VALIDATION_ERROR');
        }
        mimeType = parsed.data.mimeType.toLowerCase().split(';')[0].trim();
        let b64 = parsed.data.dataBase64.trim();
        const dataUriMatch = /^data:([^;]+);base64,(.+)$/s.exec(b64);
        if (dataUriMatch) {
          b64 = dataUriMatch[2];
        }
        rawBuffer = Buffer.from(b64, 'base64');
        rawFilename = parsed.data.filename ?? parsed.data.fileName ?? 'upload';
        transactionId = parsed.data.transactionId ?? null;
      }

      const ext = ALLOWED_ATTACHMENT_MIMES[mimeType];
      if (!ext) {
        throw badRequest(
          '不支持的文件格式，仅允许 PNG、JPEG、WebP、GIF 图片或 PDF 文档',
          'UNSUPPORTED_MIME_TYPE'
        );
      }

      if (rawBuffer.length === 0) {
        throw badRequest('上传文件不能为空', 'EMPTY_FILE');
      }
      if (rawBuffer.length > MAX_ATTACHMENT_BYTES) {
        throw payloadTooLarge('附件大小不能超过 5MB');
      }

      if (transactionId) {
        const tx = db
          .prepare('SELECT id FROM transactions WHERE id = ? AND ledger_id = ?')
          .get(transactionId, ledgerId);
        if (!tx) {
          throw badRequest('关联账单不存在或不属于当前账本', 'INVALID_TRANSACTION');
        }
      }

      const attId = newId();
      const safeName = sanitizeFilename(rawFilename, ext);
      const relPath = path.join(ledgerId, `${attId}.${ext}`);
      const absPath = resolveSafeUploadPath(config.uploadsDir, relPath);

      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, rawBuffer);

      const ts = nowIso();
      try {
        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO attachments (
              id, ledger_id, transaction_id, filename, mime_type, size_bytes, storage_rel_path, created_by_user_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(attId, ledgerId, transactionId, safeName, mimeType, rawBuffer.length, relPath, req.authUser!.id, ts);

          recordAuditLog(db, {
            ledgerId,
            actorUserId: req.authUser!.id,
            actorMemberId: ctx.member.id,
            actorName: ctx.member.displayName,
            action: 'attachment.upload',
            entityType: 'attachment',
            entityId: attId,
            summary: `上传附件「${safeName}」`,
            detail: { mimeType, sizeBytes: rawBuffer.length, transactionId },
          });
        });
      } catch (err) {
        try {
          fs.unlinkSync(absPath);
        } catch {
          // ignore cleanup error
        }
        throw err;
      }

      const attachment: Attachment = {
        id: attId,
        ledgerId,
        transactionId,
        filename: safeName,
        mimeType,
        sizeBytes: rawBuffer.length,
        createdBy: req.authUser!.id,
        createdAt: ts,
        url: `/api/ledgers/${ledgerId}/attachments/${attId}`,
      };

      return reply.status(201).send({ attachment });
    }
  );

  // Ledger-authorized download
  app.get(
    '/api/ledgers/:id/attachments/:attId',
    { preHandler: [guards.requireLedgerRole('viewer')] },
    async (req, reply) => {
      const ledgerId = req.ledgerContext!.ledger.id;
      const { attId } = req.params as { id: string; attId: string };

      const row = db
        .prepare('SELECT * FROM attachments WHERE id = ? AND ledger_id = ?')
        .get(attId, ledgerId) as unknown as AttachmentRow | undefined;

      if (!row) {
        throw notFound('附件不存在');
      }

      const absPath = resolveSafeUploadPath(config.uploadsDir, row.storage_rel_path);
      if (!fs.existsSync(absPath)) {
        throw notFound('附件文件已丢失');
      }

      const content = fs.readFileSync(absPath);
      const encodedName = encodeURIComponent(row.filename);
      reply.header('Content-Type', row.mime_type);
      reply.header('Content-Disposition', `inline; filename*=UTF-8''${encodedName}`);
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, max-age=3600');
      return reply.send(content);
    }
  );

  // Delete attachment
  app.delete(
    '/api/ledgers/:id/attachments/:attId',
    { preHandler: [guards.requireLedgerRole('editor')] },
    async (req) => {
      const ctx = req.ledgerContext!;
      const ledgerId = ctx.ledger.id;
      const { attId } = req.params as { id: string; attId: string };

      const row = db
        .prepare('SELECT * FROM attachments WHERE id = ? AND ledger_id = ?')
        .get(attId, ledgerId) as unknown as AttachmentRow | undefined;
      if (!row) {
        throw notFound('附件不存在');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM attachments WHERE id = ? AND ledger_id = ?').run(attId, ledgerId);
        recordAuditLog(db, {
          ledgerId,
          actorUserId: req.authUser!.id,
          actorMemberId: ctx.member.id,
          actorName: ctx.member.displayName,
          action: 'attachment.delete',
          entityType: 'attachment',
          entityId: attId,
          summary: `删除附件「${row.filename}」`,
        });
      });

      try {
        const absPath = resolveSafeUploadPath(config.uploadsDir, row.storage_rel_path);
        if (fs.existsSync(absPath)) {
          fs.unlinkSync(absPath);
        }
      } catch {
        // ignore fs cleanup error
      }

      return { ok: true, id: attId };
    }
  );
}
