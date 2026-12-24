import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Ravi Kumar' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, { message: 'fullName may contain letters, spaces, dots, apostrophes and hyphens' })
  fullName?: string;

  @ApiPropertyOptional({ example: 'ravi@example.com', nullable: true, description: 'Send null to remove' })
  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, v) => v !== null)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}

export class ChangePhoneSendDto {
  @ApiProperty({ example: '+919812345678' })
  @IsString()
  @MaxLength(20)
  phone: string;
}

export class ChangePhoneVerifyDto extends ChangePhoneSendDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}
