/** Writes docs/api/openapi.json from the live NestJS metadata (requires DATABASE_URL to be reachable). */
import { writeFileSync } from 'fs';
import { join } from 'path';
import { buildOpenApi, createApp } from '../bootstrap';
import { loadConfig } from '../config/app-config';

async function main() {
  const app = await createApp(loadConfig());
  await app.init();
  const out = join(__dirname, '../../../../docs/api/openapi.json');
  writeFileSync(out, JSON.stringify(buildOpenApi(app), null, 2));
  console.log(`OpenAPI written to ${out}`);
  await app.close();
}

void main();
