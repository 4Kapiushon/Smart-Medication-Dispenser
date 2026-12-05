import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adminInputFromEnv } from '../src/lib/adminInput';
import { cspDirectives, isSpaRoute } from '../src/webApp';

describe('create-admin input', () => {
  it('reads and normalises the env', () => {
    assert.deepEqual(adminInputFromEnv({ ADMIN_EMAIL: ' Boss@Example.ORG ', ADMIN_PASSWORD: 'a-long-password-1' }), {
      email: 'boss@example.org',
      password: 'a-long-password-1',
      name: 'Administrator',
    });
  });
  it('explains what is missing or too weak', () => {
    assert.throws(() => adminInputFromEnv({}), /ADMIN_EMAIL is not set; ADMIN_PASSWORD is not set/);
    assert.throws(() => adminInputFromEnv({ ADMIN_EMAIL: 'x@example.org', ADMIN_PASSWORD: 'short' }), /at least 12/);
    assert.throws(() => adminInputFromEnv({ ADMIN_EMAIL: 'nope', ADMIN_PASSWORD: 'a-long-password-1' }), /valid email/);
    assert.throws(() => adminInputFromEnv({ ADMIN_EMAIL: 'x@example.org', ADMIN_PASSWORD: 'a'.repeat(73) }), /at most 72/);
  });
});

describe('web app routing', () => {
  it('client-side routes get index.html', () => {
    for (const p of ['/', '/login', '/app/history', '/care/patients/abc', '/notifications/settings', '/admin']) {
      assert.equal(isSpaRoute(p), true, p);
    }
  });
  it('API, device API, health and files do not', () => {
    for (const p of ['/api', '/api/auth/me', '/device/v1/schedule', '/health', '/assets/index-abc.js', '/sw.js', '/manifest.webmanifest', '/missing.png']) {
      assert.equal(isSpaRoute(p), false, p);
    }
  });
  it('CSP allows only this origin for scripts and no inline scripts', () => {
    assert.deepEqual(cspDirectives.scriptSrc, ["'self'"]);
    assert.deepEqual(cspDirectives.scriptSrcAttr, ["'none'"]);
    assert.deepEqual(cspDirectives.frameAncestors, ["'none'"]);
    assert.deepEqual(cspDirectives.workerSrc, ["'self'"]);
  });
});
