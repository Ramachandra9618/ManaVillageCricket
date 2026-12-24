/**
 * Bootstrap a Platform Super Admin (there is intentionally no API to grant this role).
 * Usage: npm run admin:grant -w services/backend -- +919876543210 "Full Name"
 * Creates the user if they have never logged in.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { normalizePhone } from '../auth/phone';
import { loadConfig } from '../config/app-config';
import { buildDataSourceOptions } from '../database/orm';
import { AuditLog } from '../entities/village.entities';
import { Role, User, UserRole } from '../entities/user.entities';

async function main() {
  const [rawPhone, fullName] = process.argv.slice(2);
  if (!rawPhone) {
    console.error('Usage: npm run admin:grant -- <phone> ["Full Name"]');
    process.exit(1);
  }
  const phone = normalizePhone(rawPhone);
  const ds = await new DataSource(buildDataSourceOptions(loadConfig().databaseUrl)).initialize();
  try {
    await ds.transaction(async (m) => {
      await m.query(`INSERT INTO users (phone_e164, full_name, status) VALUES ($1, $2, 'ACTIVE') ON CONFLICT (phone_e164) DO NOTHING`, [phone, fullName ?? null]);
      const user = await m.getRepository(User).findOneByOrFail({ phoneE164: phone });
      if (fullName && !user.fullName) await m.update(User, { id: user.id }, { fullName });
      const role = await m.getRepository(Role).findOneByOrFail({ code: 'SUPER_ADMIN' });
      const has = await m.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role_id = $2 AND revoked_at IS NULL`, [user.id, role.id]);
      if (has.length) {
        console.log(`${phone} is already a SUPER_ADMIN`);
        return;
      }
      await m.getRepository(UserRole).save({ userId: user.id, roleId: role.id, scopeType: 'PLATFORM', scopeId: null, grantedBy: null });
      await m.insert(AuditLog, { actorUserId: null, action: 'PLATFORM_ROLE_GRANTED', entityType: 'user', entityId: user.id, metadata: { role: 'SUPER_ADMIN', via: 'cli' } });
      console.log(`Granted SUPER_ADMIN to ${phone} (user ${user.id})`);
    });
  } finally {
    await ds.destroy();
  }
}

void main();
