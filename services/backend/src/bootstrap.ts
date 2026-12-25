import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AppException, ErrorCode } from './common/app-exception';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { LiveIoAdapter } from './live/live.gateway';
import { trustBffClientIp } from './common/client-ip';
import { AppConfig } from './config/app-config';

/** Creates the application with production middleware (used by main.ts and the OpenAPI export). */
export async function createApp(config: AppConfig): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    logger: config.nodeEnv === 'test' ? ['error'] : ['log', 'warn', 'error'],
  });
  return configureApp(app, config);
}

/** Applies middleware, prefix, validation and error format. Integration tests call this too. */
export function configureApp(app: NestExpressApplication, config: AppConfig): NestExpressApplication {
  app.set('trust proxy', config.trustProxy);
  if (config.bffSharedSecret) app.use(trustBffClientIp(config.bffSharedSecret));
  app.use(helmet());
  // 256 KB leaves room for a profile photo (apps send about 30 KB; the server caps the image at 150 KB).
  app.useBodyParser('json', { limit: '256kb' });
  app.enableCors({ origin: config.corsOrigins, credentials: false });
  app.useWebSocketAdapter(new LiveIoAdapter(app, config.corsOrigins));
  app.setGlobalPrefix(config.apiPrefix);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        AppException.badRequest(
          ErrorCode.VALIDATION_FAILED,
          'Some fields are invalid',
          errors.map((e) => ({ field: e.property, errors: Object.values(e.constraints ?? {}) })),
        ),
    }),
  );
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const doc = new DocumentBuilder()
    .setTitle('Mana Village Cricket API')
    .setDescription(
      'REST API v1. Errors use { statusCode, code, message, details? }. Authenticate with `Authorization: Bearer <accessToken>` from POST /auth/verify-otp.',
    )
    .setVersion('1.0.0-phase1')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, doc);
}
