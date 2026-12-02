import type { ServerResponse } from 'node:http';
import type { SSEEvent, SSEEventType } from '@bookisle/core';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

export interface SSEClient {
  id: string;
  ledgerId: string;
  userId: string;
  res: ServerResponse;
}

export class SSEHub {
  private readonly channels = new Map<string, Set<SSEClient>>();
  private readonly heartbeatTimer: NodeJS.Timeout;

  constructor(heartbeatMs = 25_000) {
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, heartbeatMs);
    this.heartbeatTimer.unref();
  }

  subscribe(ledgerId: string, userId: string, res: ServerResponse): SSEClient {
    const client: SSEClient = {
      id: newId(),
      ledgerId,
      userId,
      res,
    };

    let set = this.channels.get(ledgerId);
    if (!set) {
      set = new Set();
      this.channels.set(ledgerId, set);
    }
    set.add(client);

    const welcome: SSEEvent<{ clientId: string }> = {
      id: newId(),
      type: 'connected',
      ledgerId,
      actorUserId: userId,
      timestamp: nowIso(),
      payload: { clientId: client.id },
    };
    this.writeEvent(client, welcome);

    const cleanup = () => {
      this.unsubscribe(client);
    };
    res.on('close', cleanup);
    res.on('error', cleanup);

    return client;
  }

  unsubscribe(client: SSEClient): void {
    const set = this.channels.get(client.ledgerId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.channels.delete(client.ledgerId);
    }
  }

  broadcast<T = Record<string, unknown>>(
    ledgerId: string,
    type: SSEEventType,
    payload: T,
    actorUserId: string | null = null
  ): SSEEvent<T> {
    const event: SSEEvent<T> = {
      id: newId(),
      type,
      ledgerId,
      actorUserId,
      timestamp: nowIso(),
      payload,
    };

    const set = this.channels.get(ledgerId);
    if (!set || set.size === 0) {
      return event;
    }

    for (const client of Array.from(set)) {
      if (!this.writeEvent(client, event)) {
        this.unsubscribe(client);
      }
    }
    return event;
  }

  subscriberCount(ledgerId?: string): number {
    if (ledgerId) {
      return this.channels.get(ledgerId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.channels.values()) {
      total += set.size;
    }
    return total;
  }

  close(): void {
    clearInterval(this.heartbeatTimer);
    for (const set of this.channels.values()) {
      for (const client of set) {
        try {
          if (!client.res.writableEnded) {
            client.res.end();
          }
        } catch {
          // ignore close errors
        }
      }
    }
    this.channels.clear();
  }

  private writeEvent(client: SSEClient, event: SSEEvent<unknown>): boolean {
    if (client.res.writableEnded || client.res.destroyed) {
      return false;
    }
    try {
      const frame = `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
      client.res.write(frame);
      return true;
    } catch {
      return false;
    }
  }

  private sendHeartbeat(): void {
    for (const set of this.channels.values()) {
      for (const client of Array.from(set)) {
        if (client.res.writableEnded || client.res.destroyed) {
          this.unsubscribe(client);
          continue;
        }
        try {
          client.res.write(`: heartbeat ${Date.now()}\n\n`);
        } catch {
          this.unsubscribe(client);
        }
      }
    }
  }
}
