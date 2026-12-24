import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class SendOtpDto {
  @ApiProperty({ example: '+919876543210', description: 'Mobile number. Without a country code it is treated as Indian (+91).' })
  @IsString()
  @MaxLength(20)
  phone: string;
}

export class VerifyOtpDto extends SendOtpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code: string;

  @ApiPropertyOptional({ example: 'Pixel 7', description: 'Shown in the session list' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @Length(40, 200)
  refreshToken: string;
}

export class PinLoginDto extends SendOtpDto {
  @ApiProperty({ example: '2580', description: '4-digit PIN' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be 4 digits' })
  pin: string;

  @ApiPropertyOptional({ example: 'Pixel 7' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;
}

export class SetPinDto {
  @ApiProperty({ example: '2580', description: 'New 4-digit PIN (not one digit repeated, not a run like 1234)' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be 4 digits' })
  pin: string;

  @ApiPropertyOptional({ description: 'Required to change an existing PIN, unless you logged in with an OTP in the last 15 minutes (forgotten PIN)' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be 4 digits' })
  currentPin?: string;
}

const PERSON = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;

/** Sign-up without SMS (PHONE_VERIFICATION=none). */
export class SignupDto extends SendOtpDto {
  @ApiProperty({ example: 'Ravi Kumar' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 100)
  @Matches(PERSON, { message: 'fullName may contain letters, spaces, dots, apostrophes and hyphens' })
  fullName: string;

  @ApiProperty({ example: '2580', description: 'New 4-digit PIN (not one digit repeated, not a run like 1234)' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be 4 digits' })
  pin: string;

  @ApiPropertyOptional({ example: 'Pixel 7' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;
}

/** Set a new PIN with the one-time code from a village admin. */
export class ResetPinDto extends SendOtpDto {
  @ApiProperty({ example: '483920', description: '6-digit reset code given by your village admin' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'The reset code is 6 digits' })
  code: string;

  @ApiProperty({ example: '2580' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be 4 digits' })
  pin: string;

  @ApiPropertyOptional({ example: 'Pixel 7' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;
}
