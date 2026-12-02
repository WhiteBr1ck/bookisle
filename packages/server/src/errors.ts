export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, code = 'BAD_REQUEST', details?: unknown): HttpError {
  return new HttpError(400, code, message, details);
}

export function unauthorized(message = '请先登录', code = 'UNAUTHORIZED'): HttpError {
  return new HttpError(401, code, message);
}

export function forbidden(message = '没有权限执行此操作', code = 'FORBIDDEN'): HttpError {
  return new HttpError(403, code, message);
}

export function notFound(message = '资源不存在', code = 'NOT_FOUND'): HttpError {
  return new HttpError(404, code, message);
}

export function conflict(message: string, code = 'CONFLICT', details?: unknown): HttpError {
  return new HttpError(409, code, message, details);
}

export function payloadTooLarge(message = '文件大小超过限制', code = 'PAYLOAD_TOO_LARGE'): HttpError {
  return new HttpError(413, code, message);
}
