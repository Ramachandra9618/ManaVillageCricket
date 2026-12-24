import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi, createApp } from './bootstrap';
import { loadConfig } from './config/app-config';

async function main() {
  const config = loadConfig();
  const app = await createApp(config);
  if (!config.isProduction) {
    SwaggerModule.setup('api/docs', app, buildOpenApi(app));
  }
  // HOST=127.0.0.1 in production: only the reverse proxy (Caddy) on the same machine can reach the API.
  await app.listen(config.port, process.env.HOST ?? '0.0.0.0');
  Logger.log(`API listening on http://localhost:${config.port}/${config.apiPrefix}${config.isProduction ? '' : ` (docs: /api/docs)`}`, 'Bootstrap');
}

void main();
