import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthContext, CurrentAuth, OptionalAuth, ReqMeta, RequestMeta } from '../common/auth-context';
import { PhotosService } from './photos.service';

export class SetPhotoDto {
  @ApiProperty({ description: 'The photo as base64 or a data: URL (JPEG, PNG or WebP; apps shrink it to about 320×320 first)' })
  @IsString()
  @MaxLength(210_000)
  image: string;
}

@ApiTags('users')
@Controller('users')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Put('me/photo')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Set or replace your profile photo (optional). Also shown on your linked player profiles.' })
  set(@CurrentAuth() auth: AuthContext, @Body() dto: SetPhotoDto, @ReqMeta() meta: RequestMeta) {
    return this.photos.set(auth, dto.image, meta);
  }

  @Delete('me/photo')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove your profile photo' })
  remove(@CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta) {
    return this.photos.remove(auth, meta);
  }

  @Get(':id/photo')
  @OptionalAuth()
  @ApiOperation({ summary: "A user's profile photo (public, like their name). The ?v= in profileImageUrl changes with each new photo." })
  async get(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const photo = await this.photos.get(id);
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    res.send(photo.bytes);
  }
}
