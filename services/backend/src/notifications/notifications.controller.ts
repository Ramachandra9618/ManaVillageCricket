import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { AuthContext, CurrentAuth } from '../common/auth-context';
import { PaginationQueryDto } from '../villages/dto/village.dto';
import { NotificationsService } from './notifications.service';

class ListNotificationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unread?: boolean;
}

class MarkReadDto {
  @ApiPropertyOptional({ description: 'Notification ids; omit to mark all as read' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids?: string[];
}

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Your notifications, newest first, with the unread count' })
  list(@CurrentAuth() auth: AuthContext, @Query() q: ListNotificationsQueryDto) {
    return this.notifications.list(auth.user.id, q.page, q.limit, !!q.unread);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Number of unread notifications (for the bell badge)' })
  async unread(@CurrentAuth() auth: AuthContext) {
    return { unread: await this.notifications.unreadCount(auth.user.id) };
  }

  @Post('read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark notifications as read (all when ids is omitted)' })
  read(@CurrentAuth() auth: AuthContext, @Body() dto: MarkReadDto) {
    return this.notifications.markRead(auth.user.id, dto.ids ?? 'all');
  }
}
