import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changePasswordSchema } from '../src/lib/passwordChange';

const parse = (body: unknown) => changePasswordSchema.safeParse(body);
const messages = (body: unknown) => {
  const r = parse(body);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('change-password input', () => {
  it('accepts a new password of 12 to 72 characters', () => {
    assert.equal(parse({ currentPassword: 'old-password', newPassword: 'a'.repeat(12) }).success, true);
    assert.equal(parse({ currentPassword: 'old-password', newPassword: 'a'.repeat(72) }).success, true);
  });

  it('rejects a new password that is too short or too long', () => {
    assert.deepEqual(messages({ currentPassword: 'old-password', newPassword: 'a'.repeat(11) }), [
      'newPassword: New password must have at least 12 characters',
    ]);
    assert.deepEqual(messages({ currentPassword: 'old-password', newPassword: 'a'.repeat(73) }), [
      'newPassword: New password must have at most 72 characters',
    ]);
  });

  it('rejects a new password equal to the current one', () => {
    assert.deepEqual(messages({ currentPassword: 'same-password-1', newPassword: 'same-password-1' }), [
      'newPassword: New password must be different from the current one',
    ]);
  });

  it('requires the current password', () => {
    assert.equal(parse({ newPassword: 'a-long-new-password' }).success, false);
    assert.equal(parse({ currentPassword: '', newPassword: 'a-long-new-password' }).success, false);
  });

  it('never puts a password into an error message', () => {
    const secret = 'Sup3r-secret-value';
    for (const body of [
      { currentPassword: secret, newPassword: secret },
      { currentPassword: secret, newPassword: 'short' },
    ]) {
      for (const m of messages(body)) assert.equal(m.includes(secret) || m.includes('short'), false, m);
    }
  });
});
