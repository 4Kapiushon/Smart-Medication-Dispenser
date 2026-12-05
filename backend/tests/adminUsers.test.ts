import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADMIN_USER_SELECT, resetAuditLine, TEMP_PASSWORD_LENGTH, temporaryPassword } from '../src/lib/adminUsers';
import { changePasswordSchema } from '../src/lib/passwordChange';

describe('admin user management', () => {
  it('temporary passwords are 16+ characters, unambiguous and different every time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const pw = temporaryPassword();
      assert.ok(pw.length >= 16 && pw.length === TEMP_PASSWORD_LENGTH, pw);
      assert.match(pw, /^[A-HJ-NP-Z2-9]+$/);
      seen.add(pw);
    }
    assert.equal(seen.size, 200);
  });

  it('a temporary password can be replaced through change-password', () => {
    const temp = temporaryPassword();
    assert.equal(changePasswordSchema.safeParse({ currentPassword: temp, newPassword: 'my-new-password-1' }).success, true);
  });

  it('the user list never selects the password hash', () => {
    assert.equal('passwordHash' in ADMIN_USER_SELECT, false);
    assert.deepEqual(Object.keys(ADMIN_USER_SELECT).sort(), ['createdAt', 'email', 'id', 'mustChangePassword', 'name', 'role']);
  });

  it('the audit line has admin id, target id and time, and nothing else', () => {
    const line = resetAuditLine('admin-1', 'user-2', new Date('2026-12-05T10:00:00Z'));
    assert.ok(line.startsWith('[audit] '));
    assert.deepEqual(JSON.parse(line.slice('[audit] '.length)), {
      event: 'admin.reset-password',
      adminId: 'admin-1',
      targetUserId: 'user-2',
      at: '2026-12-05T10:00:00.000Z',
    });
  });
});
