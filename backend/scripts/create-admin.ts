/**
 * Creates the administrator account in any environment (the demo seed refuses production).
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin          create, or reset the password
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin -- --if-missing
 *                                                                   create only if missing (container start)
 * Never prints the password. An existing non-admin account with that email is left alone (exit 1).
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { adminInputFromEnv } from '../src/lib/adminInput';

async function main() {
  const ifMissing = process.argv.includes('--if-missing');
  const input = adminInputFromEnv(process.env);
  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing && existing.role !== 'ADMIN') {
      throw new Error(`${input.email} already exists with role ${existing.role}. Use another ADMIN_EMAIL.`);
    }
    if (existing && ifMissing) {
      console.log(`[create-admin] ${input.email} already exists, nothing changed.`);
      return;
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash, emailVerifiedAt: existing.emailVerifiedAt ?? new Date() },
      });
      console.log(`[create-admin] password of admin ${input.email} was reset.`);
    } else {
      // created by the operator: no email verification needed
      await prisma.user.create({
        data: { email: input.email, name: input.name, role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
      });
      console.log(`[create-admin] admin ${input.email} created.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(`[create-admin] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
