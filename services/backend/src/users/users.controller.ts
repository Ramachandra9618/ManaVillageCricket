import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import { ChangePhoneSendDto, ChangePhoneVerifyDto, UpdateProfileDto } from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch()
  @ApiOperation({ summary: 'Update own profile (full name, optional email)' })
  update(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateProfileDto, @ReqMeta() meta: RequestMeta) {
    return this.users.updateProfile(auth, dto, meta);
  }

  @Get('villages')
  @ApiOperation({ summary: 'Villages I belong to, have requested, or administer' })
  villages(@CurrentAuth() auth: AuthContext) {
    return this.users.myVillages(auth.user.id);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Active login sessions (devices)' })
  sessions(@CurrentAuth() auth: AuthContext) {
    return this.users.sessions(auth);
  }

  @Delete('sessions/:sessionId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Log out a device' })
  async revoke(@CurrentAuth() auth: AuthContext, @Param('sessionId', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    await this.users.revokeSession(auth, id, meta);
  }

  @Post('phone/send-otp')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start changing the account phone number (OTP sent to the new number)' })
  sendPhoneOtp(@CurrentAuth() auth: AuthContext, @Body() dto: ChangePhoneSendDto, @ReqMeta() meta: RequestMeta) {
    return this.users.sendPhoneChangeOtp(auth, dto.phone, meta);
  }

  @Post('phone/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Confirm the new phone number with its OTP' })
  verifyPhone(@CurrentAuth() auth: AuthContext, @Body() dto: ChangePhoneVerifyDto, @ReqMeta() meta: RequestMeta) {
    return this.users.verifyPhoneChange(auth, dto.phone, dto.code, meta);
  }
}
