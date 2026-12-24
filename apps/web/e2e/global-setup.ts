import { execSync } from 'child_process';
import { join } from 'path';

/**
 * Rebuilds the test database from migrations, so every run starts empty and earlier runs' villages
 * cannot trigger duplicate warnings. Only a database whose name ends in _test is touched.
 */
export default function globalSetup() {
  execSync('npm run test:db:reset', {
    cwd: join(__dirname, '../../../services/backend'),
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'ignore',
  });
}
