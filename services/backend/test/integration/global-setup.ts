import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadConfig } from '../../src/config/app-config';
import { buildDataSourceOptions } from '../../src/database/orm';

/** Rebuilds the test database schema from migrations once per run (verifies migrations apply cleanly). */
export default async function globalSetup() {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
  if (!/_test\b/.test(config.databaseUrl)) {
    throw new Error(`Refusing to reset a database whose name does not end in _test: ${config.databaseUrl}`);
  }
  const ds = await new DataSource(buildDataSourceOptions(config.databaseUrl)).initialize();
  await ds.query('DROP SCHEMA public CASCADE');
  await ds.query('CREATE SCHEMA public');
  await ds.runMigrations({ transaction: 'each' });
  // Down + up proves the migration is reversible.
  await ds.undoLastMigration({ transaction: 'each' });
  await ds.runMigrations({ transaction: 'each' });
  await ds.destroy();
}
