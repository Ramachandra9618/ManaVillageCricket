import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { LiveService } from './live.service';

/**
 * On match controllers: after any successful write to /matches/:id/..., tell the match's viewers.
 * The handler has returned, so its transaction is committed; failed requests broadcast nothing.
 */
@Injectable()
export class LiveUpdateInterceptor implements NestInterceptor {
  constructor(private readonly live: LiveService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const matchId = req.params?.id;
    if (Array.isArray(matchId)) return next.handle();
    if (req.method === 'GET' || !matchId) return next.handle();
    const reason = context.getHandler().name;
    return next.handle().pipe(tap(() => this.live.matchChanged(matchId, reason)));
  }
}
