import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthContext, CurrentAuth, ReqMeta, RequestMeta, RequirePermissions } from '../common/auth-context';
import { PERMISSIONS } from '../rbac/rbac.service';
import { SettingsService } from '../settings/settings.service';
import { PaginationQueryDto, UpdateVillageDto } from '../villages/dto/village.dto';
import { AccessRequestsService } from '../villages/access-requests.service';
import { VillagesService } from '../villages/villages.service';
import { PinResetService } from '../villages/pin-reset.service';
import { AdminService } from './admin.service';
import {
  AdminAccessRequestsQueryDto,
  AdminAddToVillageDto,
  AdminDeleteDto,
  AdminUsersQueryDto,
  AdminUserStatusDto,
  AdminVillagesQueryDto,
  AdminVillageStatusDto,
  AuditLogsQueryDto,
  ResolveAccessRequestDto,
  ResolveVillageReviewDto,
  UpdateSettingDto,
} from './dto/admin.dto';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

/** Platform Admin dashboard API. Every route is permission-checked server-side. */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly villages: VillagesService,
    private readonly accessRequests: AccessRequestsService,
    private readonly settings: SettingsService,
    private readonly pinReset: PinResetService,
  ) {}

  @Get('overview')
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Platform overview counts and work queues' })
  overview() {
    return this.admin.overview();
  }

  // ---------- Users ----------
  @Get('users')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'Search users (phone numbers are masked)' })
  users(@Query() query: AdminUsersQueryDto) {
    return this.admin.listUsers(query);
  }

  @Patch('users/:id/status')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'Suspend (revokes all sessions) or reactivate a user' })
  userStatus(@Uuid('id') id: string, @Body() dto: AdminUserStatusDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.admin.setUserStatus(id, dto.status, dto.reason, auth, meta);
  }

  @Post('users/:id/pin-reset')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'One-time PIN reset code (24 h) for any user, including village owners' })
  userPinReset(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.pinReset.issueByPlatform(id, auth, meta);
  }

  // ---------- Villages ----------
  @Get('villages')
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'All villages in any status' })
  villagesList(@Query() query: AdminVillagesQueryDto) {
    return this.admin.listVillages(query);
  }

  @Patch('villages/:id')
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Edit any village field, including identity (re-checked for duplicates)' })
  editVillage(@Uuid('id') id: string, @Body() dto: UpdateVillageDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.villages.update(id, auth, dto, meta);
  }

  @Patch('villages/:id/status')
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Suspend or reactivate a village' })
  villageStatus(@Uuid('id') id: string, @Body() dto: AdminVillageStatusDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.admin.setVillageStatus(id, dto.action, dto.reason, auth, meta);
  }

  @Post('users/:id/memberships')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE, PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Add a user to a village as an approved member (approves their pending request if there is one)' })
  addToVillage(@Uuid('id') id: string, @Body() dto: AdminAddToVillageDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.admin.addUserToVillage(id, dto.villageId, auth, meta);
  }

  // ---------- Permanent deletion ----------
  @Delete('matches/:id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Permanently delete a match in any status, with its balls, result and statistics' })
  async deleteMatch(@Uuid('id') id: string, @Body() dto: AdminDeleteDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    await this.admin.deleteMatch(id, dto.reason, auth, meta);
  }

  @Delete('players/:id')
  @RequirePermissions(PERMISSIONS.VILLAGES_MANAGE)
  @ApiOperation({ summary: 'Delete a player; one with match history stays on old scorecards as "Deleted player"' })
  deletePlayer(@Uuid('id') id: string, @Body() dto: AdminDeleteDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.admin.deletePlayer(id, dto.reason, auth, meta);
  }

  // ---------- Duplicate review ----------
  @Get('village-reviews')
  @RequirePermissions(PERMISSIONS.VILLAGES_REVIEW)
  @ApiOperation({ summary: 'Villages awaiting duplicate review, with candidates' })
  reviews(@Query() query: PaginationQueryDto) {
    return this.admin.listReviews(query.page, query.limit);
  }

  @Post('village-reviews/:villageId/resolve')
  @RequirePermissions(PERMISSIONS.VILLAGES_REVIEW)
  @ApiOperation({ summary: 'Approve a reviewed village or reject it as a duplicate of an existing village' })
  resolveReview(@Uuid('villageId') id: string, @Body() dto: ResolveVillageReviewDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.admin.resolveReview(id, dto.decision, dto.duplicateOfVillageId, dto.note, auth, meta);
  }

  // ---------- Admin access requests / ownership disputes ----------
  @Get('access-requests')
  @RequirePermissions(PERMISSIONS.VILLAGES_REVIEW)
  @ApiOperation({ summary: 'Admin-access requests and ownership disputes across all villages' })
  accessRequestsList(@Query() query: AdminAccessRequestsQueryDto) {
    return this.accessRequests.listForPlatform(query);
  }

  @Post('access-requests/:id/resolve')
  @RequirePermissions(PERMISSIONS.VILLAGES_REVIEW)
  @ApiOperation({ summary: 'Resolve: grant admin, transfer ownership, or reject' })
  resolveAccess(@Uuid('id') id: string, @Body() dto: ResolveAccessRequestDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.accessRequests.resolveByPlatform(id, dto.decision, dto.note, !!dto.keepPreviousOwnerAsAdmin, auth, meta);
  }

  // ---------- Audit & settings ----------
  @Get('audit-logs')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({ summary: 'Audit log (newest first)' })
  auditLogs(@Query() query: AuditLogsQueryDto) {
    return this.admin.auditLogs(query);
  }

  @Get('settings')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Platform settings (duplicate-detection thresholds)' })
  settingsList() {
    return this.settings.list();
  }

  @Patch('settings/:key')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Update a platform setting' })
  updateSetting(@Param('key') key: string, @Body() dto: UpdateSettingDto, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.settings.update(key, dto.value, auth.user.id, meta);
  }
}
