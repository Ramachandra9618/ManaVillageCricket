import { INestApplicationContext } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Namespace, ServerOptions, Socket } from 'socket.io';
import { LiveService } from './live.service';

const MAX_ROOMS_PER_SOCKET = 5;
const room = (matchId: string) => `match:${matchId}`;

/**
 * Socket.IO namespace /live (default path /socket.io).
 *
 *   client → "match:join"  { ticket }   ack: { ok: true, matchId } | { ok: false, error }
 *   client → "match:leave" { matchId }  ack: { ok: true }
 *   server → "match:update" { matchId, reason, at }
 *
 * After a reconnect the client joins again with a fresh ticket and refetches the score, so it always catches
 * up on everything it missed (the score is recalculated from the ball events, never patched).
 */
@WebSocketGateway({ namespace: '/live' })
export class LiveGateway implements OnGatewayInit {
  @WebSocketServer() private server!: Namespace;

  constructor(private readonly live: LiveService) {}

  afterInit() {
    this.live.attach((u) => this.server.to(room(u.matchId)).emit('match:update', u));
  }

  @SubscribeMessage('match:join')
  async join(@ConnectedSocket() socket: Socket, @MessageBody() body: { ticket?: unknown } | undefined) {
    const matchId = this.live.verifyTicket(body?.ticket);
    if (!matchId) return { ok: false, error: 'INVALID_TICKET' };
    const joined = [...socket.rooms].filter((r) => r.startsWith('match:'));
    if (!joined.includes(room(matchId)) && joined.length >= MAX_ROOMS_PER_SOCKET) return { ok: false, error: 'TOO_MANY_MATCHES' };
    await socket.join(room(matchId));
    return { ok: true, matchId };
  }

  @SubscribeMessage('match:leave')
  async leave(@ConnectedSocket() socket: Socket, @MessageBody() body: { matchId?: unknown } | undefined) {
    if (typeof body?.matchId === 'string') await socket.leave(room(body.matchId.toLowerCase()));
    return { ok: true };
  }
}

/** Socket.IO with CORS limited to the configured web origins and small messages only. */
export class LiveIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
  ) {
    super(app);
  }

  createIOServer(port: number, options?: ServerOptions) {
    return super.createIOServer(port, { ...options, cors: { origin: this.origins, credentials: false }, maxHttpBufferSize: 10_000 });
  }
}
