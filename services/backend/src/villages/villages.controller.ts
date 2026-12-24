import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta, RequirePermissions } from '../common/auth-context';
import { PERMISSIONS } from '../rbac/rbac.service';
import { AccessRequestsService } from './access-requests.service';
import {
  AccessRequestDecisionDto,
  AddVillageAdminDto,
  CreateAccessRequestDto,
  CreateVillageDto,
  DuplicateCheckQueryDto,
  JoinVillageDto,
  ListMembersQueryDto,
  ListVillagesQueryDto,
  MembershipDecisionDto,
  UpdateVillageDto,
} from './dto/village.dto';
import { MembershipService } from './membership.service';
import { PinResetService } from './pin-reset.service';
import { VillagesService } from './villages.service';

const Uuid = (name: string) => Param(name, ParseUUIDPipe);

@ApiTags('villages')
@Controller('villages')
export class VillagesController {
  constructor(
    private readonly villages: VillagesService,
    private readonly membership: MembershipService,
    private readonly accessRequests: AccessRequestsService,
    private readonly pinReset: PinResetService,
  ) {}

  @Get('duplicate-check')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Check a proposed village for exact or possible duplicates before registering' })
  duplicateCheck(@Query() query: DuplicateCheckQueryDto) {
    return this.villages.duplicateCheck(query);
  }

  @Post()
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Register a village. The creator becomes its owner (Village Admin).' })
  @ApiConflictResponse({ description: 'VILLAGE_EXACT_DUPLICATE (blocked) or VILLAGE_POSSIBLE_DUPLICATE (confirm with confirmNotDuplicate=true)' })
  register(@CurrentAuth() auth: AuthContext, @Body() dto: CreateVillageDto, @ReqMeta() meta: RequestMeta) {
    return this.villages.register(auth, dto, meta);
  }

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: 'Search villages (public)' })
  list(@Query() query: ListVillagesQueryDto) {
    return this.villages.list(query);
  }

  @Get(':id')
  @OptionalAuth()
  @ApiOperation({ summary: 'Village details (public). Includes the caller\'s membership/admin status when authenticated.' })
  get(@Uuid('id') id: string, @CurrentAuth() auth?: AuthContext) {
    return this.villages.getDetail(id, auth);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update village. Admins: descriptive fields + GPS. Identity fields: Platform Admin only.' })
  update(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: UpdateVillageDto, @ReqMeta() meta: RequestMeta) {
    return this.villages.update(id, auth, dto, meta);
  }

  @Get(':id/duplicate-check')
  @ApiBearerAuth()
  @RequirePermissions(PERMISSIONS.VILLAGES_REVIEW)
  @ApiOperation({ summary: 'Platform Admin: possible duplicates of an existing village' })
  existingDuplicateCheck(@Uuid('id') id: string) {
    return this.villages.candidatesForExisting(id);
  }

  // ---------- Membership ----------

  @Post(':id/join')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Request membership of a village' })
  join(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: JoinVillageDto, @ReqMeta() meta: RequestMeta) {
    return this.membership.join(id, auth, dto.message, meta);
  }

  @Post(':id/leave')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Leave a village (or cancel a pending request). Owners cannot leave.' })
  async leave(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    await this.membership.leave(id, auth, meta);
  }

  @Get(':id/members')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Members (approved members see APPROVED; admins can filter by any status)' })
  members(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Query() query: ListMembersQueryDto) {
    return this.membership.list(id, auth, query);
  }

  @Patch(':id/members/:membershipId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Village Admin: approve / reject / suspend / reinstate a membership' })
  decide(
    @Uuid('id') id: string,
    @Uuid('membershipId') membershipId: string,
    @CurrentAuth() auth: AuthContext,
    @Body() dto: MembershipDecisionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.membership.decide(id, membershipId, dto.action, dto.note, auth, meta);
  }

  @Post(':id/members/:userId/pin-reset')
  @HttpCode(200)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Village admin: one-time code (24 h) for a member who forgot their PIN. Admins reset members; the owner also admins." })
  issuePinReset(@Uuid('id') id: string, @Uuid('userId') userId: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.pinReset.issueForVillageMember(id, userId, auth, meta);
  }

  // ---------- Village admins ----------

  @Get(':id/admins')
  @OptionalAuth()
  @ApiOperation({ summary: 'Village admins (display names only)' })
  admins(@Uuid('id') id: string) {
    return this.membership.listAdmins(id);
  }

  @Post(':id/admins')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Village Admin: promote an approved member to admin' })
  addAdmin(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: AddVillageAdminDto, @ReqMeta() meta: RequestMeta) {
    return this.membership.addAdmin(id, dto.userId, auth, meta);
  }

  @Delete(':id/admins/:userId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Owner / Platform Admin: remove an admin (admins may remove themselves)' })
  removeAdmin(@Uuid('id') id: string, @Uuid('userId') userId: string, @CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.membership.removeAdmin(id, userId, auth, meta);
  }

  // ---------- Admin access requests / ownership disputes ----------

  @Post(':id/admin-access-request')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Request admin access (ADMIN_ACCESS) or report an ownership issue (OWNERSHIP_DISPUTE)' })
  requestAccess(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Body() dto: CreateAccessRequestDto, @ReqMeta() meta: RequestMeta) {
    return this.accessRequests.create(id, auth, dto.type, dto.reason, meta);
  }

  @Get(':id/access-requests')
  @ApiBearerAuth()
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'APPROVED', 'REJECTED'] })
  @ApiOperation({ summary: 'Village Admin: admin-access requests for this village' })
  listAccess(@Uuid('id') id: string, @CurrentAuth() auth: AuthContext, @Query('status') status?: string) {
    const safe = ['PENDING', 'APPROVED', 'REJECTED'].includes(status ?? '') ? status : 'PENDING';
    return this.accessRequests.listForVillage(id, auth, safe);
  }

  @Patch(':id/access-requests/:requestId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Village Admin: approve (grant admin) or reject an admin-access request' })
  decideAccess(
    @Uuid('id') id: string,
    @Uuid('requestId') requestId: string,
    @CurrentAuth() auth: AuthContext,
    @Body() dto: AccessRequestDecisionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.accessRequests.decideByVillageAdmin(id, requestId, dto.action, dto.note, auth, meta);
  }
}
