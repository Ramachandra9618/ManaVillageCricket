import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthContext, CurrentAuth, Public, ReqMeta, RequestMeta } from '../common/auth-context';
import { AuthService } from './auth.service';
import { PinLoginDto, RefreshDto, ResetPinDto, SendOtpDto, SetPinDto, SignupDto, VerifyOtpDto } from './dto/auth.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('options')
  @ApiOperation({ summary: 'How sign-up works on this server: phoneVerification "none" (number + PIN) or "sms" (OTP)' })
  options() {
    return this.auth.options();
  }

  @Public()
  @Post('signup')
  @HttpCode(201)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Sign up with mobile number, name and PIN (only when PHONE_VERIFICATION=none); returns tokens' })
  signup(@Body() dto: SignupDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.signup(dto.phone, dto.fullName, dto.pin, dto.deviceName, meta);
  }

  @Public()
  @Post('reset-pin')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Set a new PIN with the one-time reset code from a village admin; logs in and signs out other devices' })
  resetPin(@Body() dto: ResetPinDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.resetPinWithCode(dto.phone, dto.code, dto.pin, dto.deviceName, meta);
  }

  @Public()
  @Post('send-otp')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send a login OTP to a mobile number (registers on first verification). Only when PHONE_VERIFICATION=sms.' })
  sendOtp(@Body() dto: SendOtpDto, @ReqMeta() meta: RequestMeta) {
    this.auth.assertSmsVerification();
    return this.auth.sendLoginOtp(dto.phone, meta);
  }

  @Public()
  @Post('verify-otp')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify OTP; returns access + refresh tokens. Creates the account on first login. Only when PHONE_VERIFICATION=sms.' })
  verifyOtp(@Body() dto: VerifyOtpDto, @ReqMeta() meta: RequestMeta) {
    this.auth.assertSmsVerification();
    return this.auth.verifyLoginOtp(dto.phone, dto.code, dto.deviceName, meta);
  }

  @Public()
  @Post('login-pin')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Log in with mobile number + 4-digit PIN; returns tokens like verify-otp. Locks for 15 minutes after 5 wrong PINs.' })
  loginPin(@Body() dto: PinLoginDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.loginWithPin(dto.phone, dto.pin, dto.deviceName, meta);
  }

  @Post('pin')
  @HttpCode(200)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Set or change the login PIN (changing needs currentPin, unless you logged in with an OTP in the last 15 minutes)' })
  setPin(@CurrentAuth() auth: AuthContext, @Body() dto: SetPinDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.setPin(auth, dto.pin, dto.currentPin, meta);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rotate the refresh token and issue a new access token' })
  refresh(@Body() dto: RefreshDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.refresh(dto.refreshToken, meta);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke the current session' })
  async logout(@CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    await this.auth.logout(auth.user.id, auth.sessionId, meta);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Current user profile, platform roles and permissions' })
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.me(auth);
  }
}
