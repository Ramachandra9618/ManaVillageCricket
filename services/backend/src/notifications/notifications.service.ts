import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AppException } from '../common/app-exception';
import { Notification } from '../entities/match.entities';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  entityType?: string | null;
  entityId?: string | null;
}

/**
 * In-app notifications (PRD §14). Written in the same transaction as the event that caused them.
 * SMS / push delivery (FCM) is Phase 8.
 */
@Injectable()
export class NotificationsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** One notification per distinct recipient; the actor never notifies themselves. */
  async notify(userIds: Array<string | null | undefined>, input: NotificationInput, actorUserId: string | null, manager?: EntityManager) {
    const recipients = [...new Set(userIds.filter((u): u is string => !!u && u !== actorUserId))];
    if (!recipients.length) return;
    await (manager ?? this.dataSource.manager).getRepository(Notification).insert(
      recipients.map((userId) => ({
        userId,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        link: input.link ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
      })),
    );
  }

  async list(userId: string, page: number, limit: number, unreadOnly: boolean) {
    const where = { userId, ...(unreadOnly ? { readAt: IsNull() } : {}) };
    const [items, total] = await this.dataSource.getRepository(Notification).findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return {
      items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, entityType: n.entityType, entityId: n.entityId, read: !!n.readAt, createdAt: n.createdAt })),
      total,
      page,
      limit,
      unread: await this.unreadCount(userId),
    };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.dataSource.getRepository(Notification).countBy({ userId, readAt: IsNull() });
  }

  async markRead(userId: string, ids: string[] | 'all') {
    const repo = this.dataSource.getRepository(Notification);
    if (ids !== 'all') {
      const owned = await repo.countBy({ id: In(ids), userId });
      if (owned !== ids.length) throw AppException.notFound('Notification');
      await repo.update({ id: In(ids), userId, readAt: IsNull() }, { readAt: new Date() });
    } else {
      await repo.update({ userId, readAt: IsNull() }, { readAt: new Date() });
    }
    return { unread: await this.unreadCount(userId) };
  }
}
