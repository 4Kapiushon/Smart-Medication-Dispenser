// End-to-end check of the whole API against a RUNNING server (see docs/testing.md).
//
//   npm run e2e                       # API_URL defaults to http://localhost:4000
//   API_URL=http://localhost:4001 npm run e2e
//
// Every run creates its own users, patients and devices (unique emails / serials), so runs do not
// depend on each other. Only the seeded admin account is reused, to register devices.
// The script plays the dispenser itself (device API), so results do not depend on the simulator.
// The missed-dose part waits for the scheduler: it runs when MISSED_GRACE_MIN (read from backend/.env,
// the same file the API reads) is 5 or less, and takes about 2 + MISSED_GRACE_MIN minutes.
// The email-verification part starts a SECOND API from this checkout (EMAIL_VERIFICATION_REQUIRED=1, emails
// written to a temporary folder instead of sent) for a few seconds; E2E_SKIP_VERIFICATION=1 skips it.
// A few checks change timestamps directly in the database (DATABASE_URL from backend/.env); they are
// skipped when that database cannot be reached.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createECDH, createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prismaPkg from '@prisma/client';

const BASE = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345!';
const GRACE_MIN = Number(process.env.MISSED_GRACE_MIN ?? 60);
const RUN_DOSE_TIMING = GRACE_MIN <= 5 && process.env.E2E_SKIP_WAIT !== '1';
const TZ = 'Europe/Istanbul';
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEVICE_ONLINE_WINDOW_SEC = 120; // backend/src/lib/deviceStatus.ts
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Direct database access for checks that need time to pass (null = not reachable: those checks are skipped)
let db = null;
async function connectDb() {
  try {
    const client = new prismaPkg.PrismaClient();
    await client.$queryRaw`SELECT 1`;
    return client;
  } catch {
    return null;
  }
}

let pass = 0;
let fail = 0;
const hashLeaks = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}Z] ${msg}`);

async function req(method, path, { token, body, key, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['X-Device-Key'] = key;
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  if (res.status === 429) {
    console.error(`\nRate limit hit on ${method} ${path}. Restart the API (limits are in memory) or wait 15 minutes.`);
    process.exit(2);
  }
  const text = await res.text();
  // no response may ever carry a password hash (field name or a bcrypt hash such as "$2a$10$...")
  if (/passwordHash|\$2[aby]\$\d\d\$/.test(text)) hashLeaks.push(`${method} ${path}`);
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 400)}`);
  }
}

/** Local 'HH:mm' (patient timezone) of a moment `msAhead` from now. */
const localHHmm = (msAhead) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(Date.now() + msAhead),
  );

async function register(tag, kind, role) {
  const r = await req('POST', '/api/auth/register', {
    body: { email: `e2e_${kind}_${tag}@example.com`, password: 'E2eTest12345!', name: `E2E ${kind} ${tag}`, role },
  });
  check(`register ${kind} (${role}) 201`, r.status === 201 && r.body.token, r.body);
  return { token: r.body.token, patientId: r.body.patientId, name: `E2E ${kind} ${tag}`, headers: r.headers };
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Starts a second API from this checkout with extra settings. Returns its URL, its log and a stop(). */
async function startApi(env) {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const url = `http://127.0.0.1:${port}`;
  const stop = () => new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) break;
    const ok = await fetch(`${url}/health`).then((r) => r.ok).catch(() => false);
    if (ok) return { url, log: () => output, stop };
    await sleep(500);
  }
  await stop();
  throw new Error(`second API did not start:\n${output}`);
}

async function main() {
  db = await connectDb();
  const health = await req('GET', '/health').catch((err) => ({ status: 0, body: String(err) }));
  if (health.status !== 200) {
    console.error(`API not reachable at ${BASE} (${health.status}): start it with "npm run dev".`);
    process.exit(2);
  }
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  log(`API ${BASE}, run ${tag}, MISSED_GRACE_MIN=${GRACE_MIN}`);

  // ---------------------------------------------------------------- config
  console.log('# config');
  const cfg = await req('GET', '/api/config');
  check('GET /api/config is public and has the timing rules',
    cfg.status === 200 && ['confirmEarlyMin', 'onTimeWindowMin', 'missedGraceMin'].every((k) => Number.isFinite(cfg.body?.[k])), cfg.body);
  const EARLY_MIN = cfg.body.confirmEarlyMin;
  check('config missedGraceMin matches backend/.env', cfg.body.missedGraceMin === GRACE_MIN, cfg.body);

  // ---------------------------------------------------------------- auth
  console.log('# auth');
  const patient = await register(tag, 'patient', 'PATIENT');
  check('patient registration returns patientId', !!patient.patientId);
  check('register sets httpOnly cookie', (patient.headers.get('set-cookie') ?? '').includes('HttpOnly'));
  const caregiver = await register(tag, 'caregiver', 'CAREGIVER');
  const doctor = await register(tag, 'doctor', 'DOCTOR');
  const stranger = await register(tag, 'stranger', 'PATIENT');
  const P = patient.patientId;
  check('duplicate email (case-insensitive) 409',
    (await req('POST', '/api/auth/register', { body: { email: `E2E_DOCTOR_${tag}@example.com`, password: 'E2eTest12345!', name: 'x', role: 'DOCTOR' } })).status === 409);
  check('self-register ADMIN 400',
    (await req('POST', '/api/auth/register', { body: { email: `e2e_a_${tag}@example.com`, password: 'E2eTest12345!', name: 'x', role: 'ADMIN' } })).status === 400);
  check('short password 400',
    (await req('POST', '/api/auth/register', { body: { email: `e2e_b_${tag}@example.com`, password: 'short', name: 'x', role: 'DOCTOR' } })).status === 400);
  check('malformed JSON 400', (await req('POST', '/api/auth/login', { raw: '{bad' })).status === 400);
  const adminLogin = await req('POST', '/api/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  check('admin login (seeded account)', adminLogin.status === 200 && adminLogin.body.token, adminLogin.body);
  const admin = adminLogin.body?.token;
  check('wrong password 401',
    (await req('POST', '/api/auth/login', { body: { email: `e2e_patient_${tag}@example.com`, password: 'Wrong12345!' } })).status === 401);
  const me = await req('GET', '/api/auth/me', { token: patient.token });
  check('me returns user and patientId', me.status === 200 && me.body.patientId === P, me.body);
  check('no token 401', (await req('GET', '/api/auth/me')).status === 401);
  check('bad token 401', (await req('GET', '/api/patients', { token: 'x.y.z' })).status === 401);
  check('logout 204', (await req('POST', '/api/auth/logout')).status === 204);

  console.log('# email verification OFF (default): nothing changes');
  check('register signs in at once (token, no verificationRequired)', !!patient.token && !('verificationRequired' in (me.body ?? {})));
  const resendOff = await req('POST', '/api/auth/resend-verification', { body: { email: `e2e_patient_${tag}@example.com` } });
  const resendOffUnknown = await req('POST', '/api/auth/resend-verification', { body: { email: `nobody_${tag}@example.com` } });
  check('resend-verification: 202, same answer for a known and an unknown email',
    resendOff.status === 202 && resendOffUnknown.status === 202 && JSON.stringify(resendOff.body) === JSON.stringify(resendOffUnknown.body), [resendOff.body, resendOffUnknown.body]);
  const badVerify = await req('POST', '/api/auth/verify-email', { body: { token: 'f'.repeat(64) } });
  check('verify-email with an unknown token 400', badVerify.status === 400 && badVerify.body?.code === 'INVALID_TOKEN', badVerify.body);
  check('verify-email without token 400', (await req('POST', '/api/auth/verify-email', { body: {} })).status === 400);
  if (db) {
    const u = await db.user.findUnique({ where: { email: `e2e_patient_${tag}@example.com` }, select: { emailVerifiedAt: true, emailVerifyTokenHash: true } });
    check('account registered while verification is off counts as verified (DB)', !!u?.emailVerifiedAt && u.emailVerifyTokenHash === null, u);
  }

  console.log('# change password');
  const pwUser = await register(tag, 'pwchange', 'DOCTOR');
  const pwEmail = `e2e_pwchange_${tag}@example.com`;
  const NEW_PW = 'E2eChanged12345!';
  const changePw = (body, token = pwUser.token) => req('POST', '/api/auth/change-password', { token, body });
  check('change password without login 401',
    (await req('POST', '/api/auth/change-password', { body: { currentPassword: 'E2eTest12345!', newPassword: NEW_PW } })).status === 401);
  const wrongCur = await changePw({ currentPassword: 'Wrong12345!', newPassword: NEW_PW });
  check('change password: wrong current password 400', wrongCur.status === 400 && wrongCur.body.error === 'Current password is wrong', wrongCur.body);
  const tooShort = await changePw({ currentPassword: 'E2eTest12345!', newPassword: 'Short1!' });
  check('change password: new password too short 400', tooShort.status === 400 && tooShort.body.issues?.[0]?.path === 'newPassword', tooShort.body);
  check('change password: same as current 400',
    (await changePw({ currentPassword: 'E2eTest12345!', newPassword: 'E2eTest12345!' })).status === 400);
  check('change password: success 204', (await changePw({ currentPassword: 'E2eTest12345!', newPassword: NEW_PW })).status === 204);
  check('old password stops working 401',
    (await req('POST', '/api/auth/login', { body: { email: pwEmail, password: 'E2eTest12345!' } })).status === 401);
  const newLogin = await req('POST', '/api/auth/login', { body: { email: pwEmail, password: NEW_PW } });
  check('new password works 200', newLogin.status === 200 && newLogin.body.token, newLogin.body);

  // ---------------------------------------------------------------- care links
  console.log('# invites / care links');
  const inv = await req('POST', `/api/patients/${P}/invite`, { token: patient.token, body: { relation: 'daughter' } });
  check('patient creates invite', inv.status === 201 && inv.body.invite.inviteCode && inv.body.invite.canEdit === false, inv.body);
  check('patient cannot accept 403', (await req('POST', '/api/care-links/accept', { token: stranger.token, body: { code: inv.body.invite.inviteCode } })).status === 403);
  const acc = await req('POST', '/api/care-links/accept', { token: caregiver.token, body: { code: inv.body.invite.inviteCode.toLowerCase() } });
  check('caregiver accepts (lowercase code)', acc.status === 200 && acc.body.careLink.patientId === P, acc.body);
  check('code is one-time 400', (await req('POST', '/api/care-links/accept', { token: doctor.token, body: { code: inv.body.invite.inviteCode } })).status === 400);
  check('viewer cannot invite 403', (await req('POST', `/api/patients/${P}/invite`, { token: caregiver.token, body: {} })).status === 403);
  const inv2 = await req('POST', `/api/patients/${P}/invite`, { token: patient.token, body: { relation: 'doctor' } });
  check('already linked 409', (await req('POST', '/api/care-links/accept', { token: caregiver.token, body: { code: inv2.body.invite.inviteCode } })).status === 409);
  check('doctor accepts', (await req('POST', '/api/care-links/accept', { token: doctor.token, body: { code: inv2.body.invite.inviteCode } })).status === 200);
  const links = await req('GET', `/api/patients/${P}/care-links`, { token: patient.token });
  check('owner lists care links', links.status === 200 && links.body.careLinks.length === 2, links.body);
  check('viewer cannot list care links 403', (await req('GET', `/api/patients/${P}/care-links`, { token: doctor.token })).status === 403);
  const docLink = links.body.careLinks.find((l) => l.member?.role === 'DOCTOR');
  check('stranger cannot delete link 404', (await req('DELETE', `/api/care-links/${docLink?.id}`, { token: stranger.token })).status === 404);
  check('member removes own link 204', (await req('DELETE', `/api/care-links/${docLink?.id}`, { token: doctor.token })).status === 204);
  check('removed doctor loses access 404', (await req('GET', `/api/patients/${P}`, { token: doctor.token })).status === 404);
  const inv3 = await req('POST', `/api/patients/${P}/invite`, { token: patient.token, body: {} });
  const pending = (await req('GET', `/api/patients/${P}/care-links`, { token: patient.token })).body.careLinks.find((l) => l.status === 'PENDING');
  check('owner deletes pending invite 204', inv3.status === 201 && (await req('DELETE', `/api/care-links/${pending?.id}`, { token: patient.token })).status === 204);

  // ---------------------------------------------------------------- patients
  console.log('# patients');
  const cgList = await req('GET', '/api/patients', { token: caregiver.token });
  check('caregiver lists linked patient', cgList.status === 200 && cgList.body.patients.some((p) => p.id === P), cgList.body);
  check('admin lists all patients', (await req('GET', '/api/patients', { token: admin })).body.patients?.some((p) => p.id === P));
  check('owner GET patient', (await req('GET', `/api/patients/${P}`, { token: patient.token })).body.access === 'owner');
  check('read-only caregiver is viewer', (await req('GET', `/api/patients/${P}`, { token: caregiver.token })).body.access === 'viewer');
  check('stranger GET patient 404', (await req('GET', `/api/patients/${P}`, { token: stranger.token })).status === 404);
  const rel = await req('POST', '/api/patients', { token: caregiver.token, body: { fullName: `E2E relative ${tag}` } });
  check('caregiver creates relative 201', rel.status === 201, rel.body);
  check('caregiver is editor of relative', (await req('GET', `/api/patients/${rel.body.patient?.id}`, { token: caregiver.token })).body.access === 'editor');
  check('patient cannot create patient 403', (await req('POST', '/api/patients', { token: patient.token, body: { fullName: 'x' } })).status === 403);
  check('bad timezone 400', (await req('POST', '/api/patients', { token: caregiver.token, body: { fullName: 'x', timezone: 'Mars/Olympus' } })).status === 400);

  // ---------------------------------------------------------------- slot times
  console.log('# slot times');
  const st = await req('GET', `/api/patients/${P}/slot-times`, { token: caregiver.token });
  check('GET slot-times (defaults)', st.status === 200 && st.body.slotTimes.MORNING === '08:00', st.body);
  const put = await req('PUT', `/api/patients/${P}/slot-times`, { token: patient.token, body: { EVENING: '19:30' } });
  check('PUT slot-times (partial)', put.status === 200 && put.body.slotTimes.EVENING === '19:30' && put.body.slotTimes.MORNING === '08:00', put.body);
  check('viewer PUT slot-times 403', (await req('PUT', `/api/patients/${P}/slot-times`, { token: caregiver.token, body: { EVENING: '19:00' } })).status === 403);
  check('invalid HH:mm 400', (await req('PUT', `/api/patients/${P}/slot-times`, { token: patient.token, body: { EVENING: '25:00' } })).status === 400);
  check('unknown slot 400', (await req('PUT', `/api/patients/${P}/slot-times`, { token: patient.token, body: { LUNCH: '12:00' } })).status === 400);

  // ---------------------------------------------------------------- medications / schedules
  console.log('# medications / schedules');
  const med = await req('POST', `/api/patients/${P}/medications`, { token: patient.token, body: { name: 'E2E vitamin', strength: '5 mg', compartmentSlot: 'EVENING' } });
  check('create medication 201', med.status === 201, med.body);
  const medId = med.body.medication?.id;
  check('viewer cannot create medication 403', (await req('POST', `/api/patients/${P}/medications`, { token: caregiver.token, body: { name: 'x' } })).status === 403);
  check('list medications', (await req('GET', `/api/patients/${P}/medications`, { token: caregiver.token })).body.medications?.some((m) => m.id === medId));
  check('update medication', (await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { strength: '10 mg' } })).body.medication?.strength === '10 mg');
  const withAll = await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { instructions: 'with food' } });
  check('update keeps fields that are not sent', withAll.body.medication?.strength === '10 mg' && withAll.body.medication.instructions === 'with food' && withAll.body.medication.compartmentSlot === 'EVENING', withAll.body);
  const cleared = await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { strength: null, instructions: null, compartmentSlot: null } });
  check('null clears strength, instructions and compartment', cleared.status === 200 && cleared.body.medication.strength === null && cleared.body.medication.instructions === null && cleared.body.medication.compartmentSlot === null && cleared.body.medication.name === 'E2E vitamin', cleared.body);
  await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { strength: '5 mg' } });
  check('empty string also clears', (await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { strength: '' } })).body.medication?.strength === null);
  check('name cannot be cleared 400', (await req('PUT', `/api/medications/${medId}`, { token: patient.token, body: { name: null } })).status === 400);
  // Weekdays relative to today (patient time), so doses always fall inside the planning horizon whatever day
  // the test runs. Sent unsorted with a duplicate; the API must store them sorted and unique.
  const today = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())}T00:00:00Z`).getUTCDay();
  const [in1, in2, in4] = [1, 2, 4].map((n) => (today + n) % 7);
  const sortedDays = JSON.stringify([in1, in2, in4].sort((a, b) => a - b));
  const sch = await req('POST', `/api/medications/${medId}/schedules`, { token: patient.token, body: { slot: 'NIGHT', doseAmount: 2, daysOfWeek: [in4, in1, in2, in2] } });
  check('create schedule 201 (days deduplicated, sorted)', sch.status === 201 && JSON.stringify(sch.body.schedule.daysOfWeek) === sortedDays, sch.body);
  const schId = sch.body.schedule?.id;
  const dosesOf = async (id) => (await req('GET', `/api/patients/${P}/doses`, { token: patient.token })).body.doses.filter((d) => d.medication.id === id);
  const d1 = await dosesOf(medId);
  check('schedule generated future doses', d1.length >= 1 && d1.every((d) => d.slot === 'NIGHT' && d.doseAmount === 2), d1);
  check('list schedules', (await req('GET', `/api/medications/${medId}/schedules`, { token: caregiver.token })).body.schedules?.length === 1);
  check('endDate before startDate 400', (await req('POST', `/api/medications/${medId}/schedules`, { token: patient.token, body: { slot: 'NIGHT', startDate: '2026-12-10', endDate: '2026-12-01' } })).status === 400);
  const upd = await req('PUT', `/api/schedules/${schId}`, { token: patient.token, body: { slot: 'EVENING' } });
  check('update schedule keeps days', upd.status === 200 && upd.body.schedule.slot === 'EVENING' && JSON.stringify(upd.body.schedule.daysOfWeek) === sortedDays, upd.body);
  const d2 = await dosesOf(medId);
  check('doses regenerated for the new slot', d2.length >= 1 && d2.every((d) => d.slot === 'EVENING'), d2);
  check('delete schedule 204', (await req('DELETE', `/api/schedules/${schId}`, { token: patient.token })).status === 204);
  check('future doses removed', (await dosesOf(medId)).length === 0);
  check('deleted schedule 404', (await req('PUT', `/api/schedules/${schId}`, { token: patient.token, body: { doseAmount: 1 } })).status === 404);
  check('delete medication 204', (await req('DELETE', `/api/medications/${medId}`, { token: patient.token })).status === 204);
  check('deleted medication hidden', !(await req('GET', `/api/patients/${P}/medications`, { token: patient.token })).body.medications.some((m) => m.id === medId));

  // A NIGHT medication used for the dose and device-error checks below
  const night = await req('POST', `/api/patients/${P}/medications`, { token: patient.token, body: { name: 'E2E night pill' } });
  await req('POST', `/api/medications/${night.body.medication.id}/schedules`, { token: patient.token, body: { slot: 'NIGHT' } });
  const nightDoses = await dosesOf(night.body.medication.id);
  check('night doses generated', nightDoses.length >= 2, nightDoses);

  // ---------------------------------------------------------------- doses / adherence
  console.log('# doses / confirm / adherence');
  const farFuture = nightDoses.find((d) => new Date(d.scheduledAt).getTime() > Date.now() + 2 * 3600e3);
  check('confirm dose not yet due 400', farFuture && (await req('POST', `/api/doses/${farFuture.id}/confirm`, { token: patient.token })).status === 400, farFuture);
  check('stranger confirm 404', (await req('POST', `/api/doses/${nightDoses[0].id}/confirm`, { token: stranger.token })).status === 404);
  check('viewer confirm 403', (await req('POST', `/api/doses/${nightDoses[0].id}/confirm`, { token: caregiver.token })).status === 403);
  check('bad date range 400', (await req('GET', `/api/patients/${P}/doses?from=notadate`, { token: patient.token })).status === 400);
  // CONFIRM_EARLY_MIN window, on the stranger's own patient record (does not disturb the timing part)
  {
    const S = stranger.patientId;
    const early = await req('POST', `/api/patients/${S}/medications`, { token: stranger.token, body: { name: 'E2E early pill' } });
    const earlyId = early.body.medication.id;
    const slots = { NOON: localHHmm((EARLY_MIN + 5) * 60_000) };
    if (EARLY_MIN >= 6) slots.EVENING = localHHmm((EARLY_MIN - 4) * 60_000);
    await req('PUT', `/api/patients/${S}/slot-times`, { token: stranger.token, body: slots });
    for (const slot of Object.keys(slots)) {
      await req('POST', `/api/medications/${earlyId}/schedules`, { token: stranger.token, body: { slot } });
    }
    const ds = (await req('GET', `/api/patients/${S}/doses`, { token: stranger.token })).body.doses.filter((d) => d.medication.id === earlyId);
    const first = (slot) => ds.filter((d) => d.slot === slot).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
    const tooEarly = await req('POST', `/api/doses/${first('NOON')?.id}/confirm`, { token: stranger.token });
    check(`confirm ${EARLY_MIN + 5} min before the dose 400 (CONFIRM_EARLY_MIN=${EARLY_MIN})`, tooEarly.status === 400 && tooEarly.body.error === 'This dose is not due yet', tooEarly.body);
    if (slots.EVENING) {
      const ok = await req('POST', `/api/doses/${first('EVENING')?.id}/confirm`, { token: stranger.token });
      check(`confirm ${EARLY_MIN - 4} min before the dose is accepted`, ok.status === 200 && ok.body.applied === true && ok.body.dose.status === 'TAKEN', ok.body);
    }
  }
  const adh = await req('GET', `/api/patients/${P}/adherence?days=7`, { token: caregiver.token });
  check('adherence (7 days)', adh.status === 200 && adh.body.byDay.length === 7, adh.body);
  check('adherence days=0 400', (await req('GET', `/api/patients/${P}/adherence?days=0`, { token: caregiver.token })).status === 400);

  // ---------------------------------------------------------------- push subscriptions / settings
  console.log('# push / notification settings');
  const pk = await req('GET', '/api/push/public-key');
  check('GET /api/push/public-key is public', pk.status === 200 && 'publicKey' in pk.body, pk.body);
  const pushOn = typeof pk.body.publicKey === 'string';
  log(`Web Push on this server: ${pushOn ? 'configured' : 'off (no VAPID keys)'}`);
  // A fake browser subscription: the host does not exist, so a real send fails with a network error
  // (logged by the API). That must never break the device API below.
  // The keys are valid P-256 / 16-byte values, so web-push really tries to send.
  const fakeSub = {
    endpoint: `https://push.invalid/e2e-${tag}`,
    keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
  check('subscribe without login 401', (await req('POST', '/api/push/subscribe', { body: fakeSub })).status === 401);
  check('subscribe http:// endpoint 400', (await req('POST', '/api/push/subscribe', { token: caregiver.token, body: { ...fakeSub, endpoint: 'http://push.invalid/x' } })).status === 400);
  check('subscribe without keys 400', (await req('POST', '/api/push/subscribe', { token: caregiver.token, body: { endpoint: fakeSub.endpoint } })).status === 400);
  check('caregiver subscribes 201', (await req('POST', '/api/push/subscribe', { token: caregiver.token, body: fakeSub })).status === 201);
  check('same subscription again is fine 201', (await req('POST', '/api/push/subscribe', { token: caregiver.token, body: fakeSub })).status === 201);
  const settings = async (token) => (await req('GET', '/api/notification-settings', { token })).body;
  const s1 = await settings(caregiver.token);
  check('settings: defaults on, one device', s1.pushEnabled === true && s1.emailEnabled === true && s1.subscriptions === 1 && s1.emailApplies === true && s1.pushAvailable === pushOn, s1);
  check('settings for a patient: email does not apply', (await settings(patient.token)).emailApplies === false);
  const s2 = await req('PUT', '/api/notification-settings', { token: caregiver.token, body: { emailEnabled: false } });
  check('switch email off', s2.status === 200 && s2.body.emailEnabled === false && s2.body.pushEnabled === true, s2.body);
  check('unknown setting 400', (await req('PUT', '/api/notification-settings', { token: caregiver.token, body: { sms: true } })).status === 400);
  check('wrong type 400', (await req('PUT', '/api/notification-settings', { token: caregiver.token, body: { pushEnabled: 'yes' } })).status === 400);
  await req('PUT', '/api/notification-settings', { token: caregiver.token, body: { emailEnabled: true } });

  // ---------------------------------------------------------------- devices / pairing
  console.log('# devices / pairing');
  const devA = await req('POST', '/api/devices', { token: admin, body: { serial: `E2E-${tag}-A` } });
  check('admin registers device (key shown once)', devA.status === 201 && devA.body.apiKey?.startsWith('dev_') && devA.body.pairingCode, devA.body);
  const devB = await req('POST', '/api/devices', { token: admin, body: { serial: `E2E-${tag}-B` } });
  check('non-admin cannot register device 403', (await req('POST', '/api/devices', { token: patient.token, body: { serial: `E2E-${tag}-X` } })).status === 403);
  check('duplicate serial 409', (await req('POST', '/api/devices', { token: admin, body: { serial: `E2E-${tag}-A` } })).status === 409);
  const keyA = devA.body.apiKey;
  const serialA = devA.body.device.serial;
  const pair = (token, body) => req('POST', '/api/devices/pair', { token, body });
  check('unpaired device: schedule 409', (await req('GET', '/device/v1/schedule', { key: keyA })).status === 409);
  check('unpaired device: heartbeat paired=false', (await req('POST', '/device/v1/heartbeat', { key: keyA, body: {} })).body.paired === false);
  check('wrong pairing code 400', (await pair(patient.token, { serial: serialA, pairingCode: 'WRONGCODE', patientId: P })).status === 400);
  check('viewer cannot pair 403', (await pair(caregiver.token, { serial: serialA, pairingCode: devA.body.pairingCode, patientId: P })).status === 403);
  const p1 = await pair(patient.token, { serial: serialA, pairingCode: devA.body.pairingCode.toLowerCase(), patientId: P });
  check('patient pairs device A (lowercase code)', p1.status === 200 && p1.body.paired === true, p1.body);
  check('pairing the same device again is OK', (await pair(patient.token, { serial: serialA, pairingCode: devA.body.pairingCode, patientId: P })).status === 200);
  check('used pairing code does not work for another patient 400', (await pair(stranger.token, { serial: serialA, pairingCode: devA.body.pairingCode, patientId: stranger.patientId })).status === 400);
  const second = await pair(patient.token, { serial: devB.body.device.serial, pairingCode: devB.body.pairingCode, patientId: P });
  check('second device for the same patient 409', second.status === 409 && second.body.error === 'This patient already has a paired device. Unpair it first.', second.body);
  const view1 = await req('GET', `/api/patients/${P}/device`, { token: caregiver.token });
  check('GET patient device shows A', view1.status === 200 && view1.body.paired === true && view1.body.serial === serialA, view1.body);

  console.log('# unpair / re-pair');
  check('viewer cannot unpair 403', (await req('DELETE', `/api/patients/${P}/device`, { token: caregiver.token })).status === 403);
  const un = await req('DELETE', `/api/patients/${P}/device`, { token: patient.token });
  const newCode = un.body?.unpaired?.[0]?.pairingCode;
  check('unpair returns a NEW pairing code once', un.status === 200 && un.body.unpaired.length === 1 && un.body.unpaired[0].serial === serialA && newCode && newCode !== devA.body.pairingCode, un.body);
  check('old device after unpair: schedule 409', (await req('GET', '/device/v1/schedule', { key: keyA })).status === 409);
  check('old device after unpair: events 409', (await req('POST', '/device/v1/events', { key: keyA, body: { doseId: nightDoses[0].id, type: 'dispensed' } })).status === 409);
  check('old device after unpair: heartbeat paired=false', (await req('POST', '/device/v1/heartbeat', { key: keyA, body: {} })).body.paired === false);
  const unpairedView = (await req('GET', `/api/patients/${P}/device`, { token: patient.token })).body;
  check('GET patient device after unpair: paired=false, status unpaired', unpairedView.paired === false && unpairedView.status === 'unpaired' && unpairedView.online === false, unpairedView);
  check('unpair again 404', (await req('DELETE', `/api/patients/${P}/device`, { token: patient.token })).status === 404);
  const p2 = await pair(patient.token, { serial: serialA, pairingCode: newCode, patientId: P });
  check('re-pair with the new code', p2.status === 200 && p2.body.paired === true, p2.body);
  check('re-paired device gets its schedule', (await req('GET', '/device/v1/schedule', { key: keyA })).status === 200);

  // ---------------------------------------------------------------- device API
  console.log('# device API');
  check('no key 401', (await req('GET', '/device/v1/schedule')).status === 401);
  check('wrong key 401', (await req('GET', '/device/v1/schedule', { key: 'dev_nope' })).status === 401);
  const hb = await req('POST', '/device/v1/heartbeat', { key: keyA, body: { firmwareVersion: 'e2e-1.0', message: 'hello from e2e' } });
  check('heartbeat', hb.status === 200 && hb.body.paired === true && hb.body.serverTime, hb.body);
  const view2 = await req('GET', `/api/patients/${P}/device`, { token: patient.token });
  check('device shows online + firmware', view2.body.online === true && view2.body.firmwareVersion === 'e2e-1.0', view2.body);
  check('badge data: status online, seen just now, window 120 s, lastSeenAt set',
    view2.body.status === 'online' && view2.body.secondsSinceSeen >= 0 && view2.body.secondsSinceSeen <= 5 &&
    view2.body.onlineWindowSec === DEVICE_ONLINE_WINDOW_SEC && !Number.isNaN(Date.parse(view2.body.lastSeenAt)), view2.body);
  check('caregiver (viewer) gets the same badge data', (await req('GET', `/api/patients/${P}/device`, { token: caregiver.token })).body.status === 'online');
  {
    // device B: paired with the stranger's patient but never sent anything -> offline, never seen
    const S = stranger.patientId;
    const pb = await pair(stranger.token, { serial: devB.body.device.serial, pairingCode: devB.body.pairingCode, patientId: S });
    const never = (await req('GET', `/api/patients/${S}/device`, { token: stranger.token })).body;
    check('badge data: paired but never seen -> offline, secondsSinceSeen null', pb.status === 200 && never.status === 'offline' && never.online === false && never.secondsSinceSeen === null && never.lastSeenAt === null, never);
    if (db) {
      await db.device.update({ where: { serial: devB.body.device.serial }, data: { lastSeenAt: new Date(Date.now() - 5 * 60_000) } });
      const old = (await req('GET', `/api/patients/${S}/device`, { token: stranger.token })).body;
      check('badge data: last seen 5 min ago -> offline, secondsSinceSeen ~300', old.status === 'offline' && old.secondsSinceSeen >= 299 && old.secondsSinceSeen <= 305, old);
      await db.device.update({ where: { serial: devB.body.device.serial }, data: { lastSeenAt: new Date(Date.now() - (DEVICE_ONLINE_WINDOW_SEC - 5) * 1000) } });
      check('badge data: last seen 115 s ago -> still online', (await req('GET', `/api/patients/${S}/device`, { token: stranger.token })).body.status === 'online');
      await db.device.update({ where: { serial: devB.body.device.serial }, data: { lastSeenAt: new Date(Date.now() - (DEVICE_ONLINE_WINDOW_SEC + 5) * 1000) } });
      check('badge data: last seen 125 s ago -> offline', (await req('GET', `/api/patients/${S}/device`, { token: stranger.token })).body.status === 'offline');
    } else {
      log('database not reachable: "last seen N min ago" checks skipped');
    }
    await req('POST', '/device/v1/heartbeat', { key: devB.body.apiKey, body: {} });
    check('badge data: a heartbeat brings it back online', (await req('GET', `/api/patients/${S}/device`, { token: stranger.token })).body.status === 'online');
  }
  const sched = await req('GET', '/device/v1/schedule?hours=48', { key: keyA });
  check('schedule shape (contract)', sched.status === 200 && sched.body.serverTime && sched.body.doses.length >= 1 &&
    sched.body.doses.every((d) => d.doseId && d.scheduledAt && d.status && d.slot && d.amount && d.medication && 'strength' in d), sched.body);
  check('schedule sorted oldest first', sched.body.doses.every((d, i, a) => i === 0 || a[i - 1].scheduledAt <= d.scheduledAt));
  check('hours=500 400', (await req('GET', '/device/v1/schedule?hours=500', { key: keyA })).status === 400);
  check('event unknown dose 404', (await req('POST', '/device/v1/events', { key: keyA, body: { doseId: 'nope', type: 'dispensed' } })).status === 404);
  check('event bad type 400', (await req('POST', '/device/v1/events', { key: keyA, body: { doseId: 'x', type: 'exploded' } })).status === 400);
  const err1 = await req('POST', '/device/v1/events', { key: keyA, body: { doseId: farFuture.id, type: 'error', errorCode: 'JAM' } });
  check('error event -> ERROR', err1.body?.applied === true && err1.body.status === 'ERROR', err1.body);
  check('repeated error event: applied=false', (await req('POST', '/device/v1/events', { key: keyA, body: { doseId: farFuture.id, type: 'error', errorCode: 'JAM' } })).body.applied === false);
  const errNotes = (await req('GET', '/api/notifications', { token: caregiver.token })).body.notifications.filter((n) => n.doseEventId === farFuture.id);
  check('caregiver notified of DEVICE_ERROR once', errNotes.length === 1 && errNotes[0].type === 'DEVICE_ERROR', errNotes);
  await sleep(1500); // the push attempt runs in the background
  check('failed push (network error) keeps the subscription', (await settings(caregiver.token)).subscriptions === 1);
  check("someone else cannot remove the subscription", (await req('DELETE', '/api/push/subscribe', { token: stranger.token, body: { endpoint: fakeSub.endpoint } })).status === 204 && (await settings(caregiver.token)).subscriptions === 1);
  check('unsubscribe 204', (await req('DELETE', '/api/push/subscribe', { token: caregiver.token, body: { endpoint: fakeSub.endpoint } })).status === 204);
  check('subscription gone', (await settings(caregiver.token)).subscriptions === 0);
  check('API still healthy after the failed push', (await req('GET', '/health')).status === 200);

  // ---------------------------------------------------------------- admin KPIs
  console.log('# admin KPIs');
  check('patient GET /api/admin/kpis 403', (await req('GET', '/api/admin/kpis', { token: patient.token })).status === 403);
  check('caregiver GET /api/admin/kpis 403', (await req('GET', '/api/admin/kpis', { token: caregiver.token })).status === 403);
  check('no login GET /api/admin/kpis 401', (await req('GET', '/api/admin/kpis')).status === 401);
  const kpi = await req('GET', '/api/admin/kpis', { token: admin });
  const isSummary = (x) => x && Number.isInteger(x.count) && 'median' in x && 'p95' in x;
  check('admin KPIs shape', kpi.status === 200 && kpi.body.days === 7 && isSummary(kpi.body.reminderDelaySec) && isSummary(kpi.body.apiResponseMs) && Array.isArray(kpi.body.adherence), kpi.body);
  check('API response time has samples, median <= p95', kpi.body.apiResponseMs.count > 10 && kpi.body.apiResponseMs.median > 0 && kpi.body.apiResponseMs.median <= kpi.body.apiResponseMs.p95, kpi.body.apiResponseMs);
  const myRow = kpi.body.adherence.find((a) => a.patientId === stranger.patientId);
  check('adherence per patient lists the early-confirm patient', myRow && myRow.fullName && 'adherencePercent' in myRow, myRow);

  // ---------------------------------------------------------------- admin: users
  console.log('# admin users / reset password');
  const adminId = adminLogin.body?.user?.id;
  check('patient GET /api/admin/users 403', (await req('GET', '/api/admin/users', { token: patient.token })).status === 403);
  check('caregiver GET /api/admin/users 403', (await req('GET', '/api/admin/users', { token: caregiver.token })).status === 403);
  check('doctor GET /api/admin/users 403', (await req('GET', '/api/admin/users', { token: doctor.token })).status === 403);
  check('no login GET /api/admin/users 401', (await req('GET', '/api/admin/users')).status === 401);
  const users = await req('GET', '/api/admin/users', { token: admin });
  const pwRow = users.body?.users?.find((u) => u.email === pwEmail);
  check('admin lists users with id, name, email, role, createdAt',
    users.status === 200 && pwRow && pwRow.id && pwRow.name && pwRow.role === 'DOCTOR' && !Number.isNaN(Date.parse(pwRow.createdAt)) && pwRow.mustChangePassword === false,
    pwRow);
  check('user list has exactly the allowed fields',
    users.body?.users?.every((u) => Object.keys(u).sort().join() === 'createdAt,email,id,mustChangePassword,name,role'), users.body?.users?.[0]);
  const resetUrl = (id) => `/api/admin/users/${id}/reset-password`;
  check('patient cannot reset a password 403', (await req('POST', resetUrl(pwRow?.id), { token: patient.token })).status === 403);
  check('caregiver cannot reset a password 403', (await req('POST', resetUrl(pwRow?.id), { token: caregiver.token })).status === 403);
  const self = await req('POST', resetUrl(adminId), { token: admin });
  check('admin cannot reset own password 400', self.status === 400 && /Change password/.test(self.body?.error), self.body);
  check('reset unknown user 404', (await req('POST', resetUrl('00000000-0000-0000-0000-000000000000'), { token: admin })).status === 404);
  const reset = await req('POST', resetUrl(pwRow?.id), { token: admin });
  const temp = reset.body?.temporaryPassword;
  // the temporary password itself is never printed, only its length
  check('admin resets password: temporary password (16+ chars) returned once',
    reset.status === 200 && typeof temp === 'string' && temp.length >= 16 && reset.body.user?.mustChangePassword === true,
    { status: reset.status, length: temp?.length, user: reset.body?.user });
  check('reset response is not cached', (reset.headers.get('cache-control') ?? '').includes('no-store'));
  check('after reset the previous password fails 401',
    (await req('POST', '/api/auth/login', { body: { email: pwEmail, password: NEW_PW } })).status === 401);
  check('a session opened before the reset is held back 403',
    (await req('GET', '/api/patients', { token: newLogin.body.token })).status === 403);
  const tempLogin = await req('POST', '/api/auth/login', { body: { email: pwEmail, password: temp } });
  check('temporary password signs in, with mustChangePassword', tempLogin.status === 200 && tempLogin.body.user?.mustChangePassword === true, tempLogin.body?.user);
  const tt = tempLogin.body?.token;
  const blocked = await req('GET', '/api/patients', { token: tt });
  check('forced change: other API routes 403 "Password change required"', blocked.status === 403 && blocked.body?.error === 'Password change required', blocked.body);
  check('forced change: /auth/me still works and says so', (await req('GET', '/api/auth/me', { token: tt })).body?.user?.mustChangePassword === true);
  const RESET_NEW_PW = 'E2eAfterReset12345!';
  check('forced change: new password accepted 204',
    (await req('POST', '/api/auth/change-password', { token: tt, body: { currentPassword: temp, newPassword: RESET_NEW_PW } })).status === 204);
  check('API works again after the change', (await req('GET', '/api/patients', { token: tt })).status === 200);
  check('temporary password works only once 401',
    (await req('POST', '/api/auth/login', { body: { email: pwEmail, password: temp } })).status === 401);
  const afterLogin = await req('POST', '/api/auth/login', { body: { email: pwEmail, password: RESET_NEW_PW } });
  check('new password signs in, flag cleared', afterLogin.status === 200 && afterLogin.body.user?.mustChangePassword === false, afterLogin.body?.user);

  // ---------------------------------------------------------------- email verification ON
  if (process.env.E2E_SKIP_VERIFICATION === '1' || !existsSync(path.join(BACKEND_DIR, 'src', 'server.ts'))) {
    console.log('# email verification ON: SKIPPED (E2E_SKIP_VERIFICATION=1 or no source checkout)');
  } else {
    await emailVerificationOn(tag);
  }

  // ---------------------------------------------------------------- dose timing
  if (!RUN_DOSE_TIMING) {
    console.log(
      process.env.E2E_SKIP_WAIT === '1'
        ? '# dose timing: SKIPPED (E2E_SKIP_WAIT=1)'
        : `# dose timing: SKIPPED (MISSED_GRACE_MIN=${GRACE_MIN}; set it to 2 in backend/.env and restart the API to run it)`,
    );
    return;
  }
  console.log('# dose timing (reminder, dispensed, taken, missed)');
  // MORNING moves to a clock minute 30-90 s from now (HH:mm drops the seconds); three medications share it:
  //   A: device dispenses and the patient confirms  -> TAKEN on time
  //   B: device dispenses, nobody confirms          -> MISSED (dispensedAt kept)
  //   C: nothing happens                            -> reminder, MISSED, then confirmed late in the app
  const slot = localHHmm(90_000);
  await req('PUT', `/api/patients/${P}/slot-times`, { token: patient.token, body: { MORNING: slot } });
  const meds = {};
  for (const k of ['A', 'B', 'C']) {
    const m = await req('POST', `/api/patients/${P}/medications`, { token: patient.token, body: { name: `E2E pill ${k}` } });
    await req('POST', `/api/medications/${m.body.medication.id}/schedules`, { token: patient.token, body: { slot: 'MORNING' } });
    const ds = (await dosesOf(m.body.medication.id)).sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
    meds[k] = ds[0];
  }
  const due = new Date(meds.A.scheduledAt).getTime();
  check(`three doses due at ${slot} (${meds.A.scheduledAt})`, ['B', 'C'].every((k) => meds[k].scheduledAt === meds.A.scheduledAt), meds);
  const onDevice = (await req('GET', '/device/v1/schedule', { key: keyA })).body.doses.map((d) => d.doseId);
  check('device schedule lists them', ['A', 'B', 'C'].every((k) => onDevice.includes(meds[k].id)));

  log(`waiting until the doses are due (${Math.round((due - Date.now()) / 1000)} s)`);
  await sleep(due - Date.now() + 2_000);
  const ev = (doseId, type) => req('POST', '/device/v1/events', { key: keyA, body: { doseId, type, ts: new Date().toISOString() } });
  check('A dispensed', (await ev(meds.A.id, 'dispensed')).body.status === 'DISPENSED');
  check('A taken', (await ev(meds.A.id, 'taken')).body.status === 'TAKEN');
  check('A taken again: applied=false', (await ev(meds.A.id, 'taken')).body.applied === false);
  check('B dispensed', (await ev(meds.B.id, 'dispensed')).body.status === 'DISPENSED');

  // The scheduler runs every minute; a dose is MISSED once it is more than MISSED_GRACE_MIN old.
  const missedBy = due + (GRACE_MIN + 1) * 60_000 + 10_000;
  log(`waiting for the scheduler to mark B and C missed (${Math.round((missedBy - Date.now()) / 1000)} s)`);
  await sleep(missedBy - Date.now());

  const now = Object.fromEntries((await req('GET', `/api/patients/${P}/doses`, { token: patient.token })).body.doses.map((d) => [d.id, d]));
  const A = now[meds.A.id], B = now[meds.B.id], C = now[meds.C.id];
  check('A TAKEN via DEVICE', A?.status === 'TAKEN' && A.confirmedVia === 'DEVICE' && A.dispensedAt, A);
  check('B MISSED, dispensedAt kept', B?.status === 'MISSED' && B.dispensedAt, B);
  check('C MISSED', C?.status === 'MISSED' && !C.dispensedAt, C);
  check('late duplicate dispensed for B: still MISSED', (await ev(meds.B.id, 'dispensed')).body.status === 'MISSED');
  check('error after MISSED: applied=false', (await ev(meds.B.id, 'error')).body.applied === false);

  const pn = (await req('GET', '/api/notifications', { token: patient.token })).body.notifications;
  check('patient got a REMINDER for C', pn.some((n) => n.type === 'REMINDER' && n.doseEventId === meds.C.id), pn.slice(0, 5));
  const cn = (await req('GET', '/api/notifications?unread=1', { token: caregiver.token })).body.notifications;
  const missedNotes = cn.filter((n) => n.type === 'MISSED_DOSE' && [meds.B.id, meds.C.id].includes(n.doseEventId));
  check('caregiver got MISSED_DOSE for B and C, once each', missedNotes.length === 2, cn.slice(0, 5));

  console.log('# notifications');
  const note = missedNotes[0];
  check('mark notification read 204', (await req('POST', `/api/notifications/${note?.id}/read`, { token: caregiver.token })).status === 204);
  check('read again is idempotent 204', (await req('POST', `/api/notifications/${note?.id}/read`, { token: caregiver.token })).status === 204);
  check("someone else's notification 404", (await req('POST', `/api/notifications/${missedNotes[1]?.id}/read`, { token: patient.token })).status === 404);
  check('unread filter hides it', !(await req('GET', '/api/notifications?unread=1', { token: caregiver.token })).body.notifications.some((n) => n.id === note?.id));

  console.log('# late confirmation and adherence');
  const late = await req('POST', `/api/doses/${meds.C.id}/confirm`, { token: patient.token });
  check('late app confirm of MISSED C -> TAKEN via APP', late.body?.applied === true && late.body.dose.status === 'TAKEN' && late.body.dose.confirmedVia === 'APP', late.body);
  check('confirm again: applied=false', (await req('POST', `/api/doses/${meds.C.id}/confirm`, { token: patient.token })).body.applied === false);
  const a1 = (await req('GET', `/api/patients/${P}/adherence?days=1`, { token: caregiver.token })).body;
  check('adherence: A on time, C late, B missed -> 33.3%', a1.onTime === 1 && a1.late === 1 && a1.missed === 1 && a1.adherencePercent === 33.3, a1);
  const k2 = (await req('GET', '/api/admin/kpis', { token: admin })).body;
  check('KPI reminder delay measured (0-120 s)', k2.reminderDelaySec.count >= 1 && k2.reminderDelaySec.median >= 0 && k2.reminderDelaySec.p95 <= 120, k2.reminderDelaySec);
  check('KPI adherence row for the patient = 33.3%', k2.adherence.find((a) => a.patientId === P)?.adherencePercent === 33.3, k2.adherence.find((a) => a.patientId === P));
}

/** Email verification with EMAIL_VERIFICATION_REQUIRED=1 on a second API whose emails go to a folder. */
async function emailVerificationOn(tag) {
  console.log('# email verification ON (second API, emails written to a temporary folder)');
  // Without SMTP the requirement must refuse to switch on, so nobody is locked out.
  const noMail = await startApi({ EMAIL_VERIFICATION_REQUIRED: '1', SMTP_HOST: '', MAIL_FROM: '', MAIL_OUTBOX_DIR: '', APP_URL: 'http://localhost:5173' });
  try {
    check('no SMTP: clear warning at startup, requirement stays off', /WARNING: EMAIL_VERIFICATION_REQUIRED is set, but email is not configured/.test(noMail.log()), noMail.log().slice(-400));
    const r = await fetch(`${noMail.url}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `e2e_nomail_${tag}@example.com`, password: 'E2eTest12345!', name: 'No mail', role: 'DOCTOR' }),
    });
    const body = await r.json();
    check('no SMTP: registering still signs in (not locked out)', r.status === 201 && !!body.token && !body.verificationRequired, body);
  } finally {
    await noMail.stop();
  }

  const outbox = await mkdtemp(path.join(tmpdir(), 'e2e-outbox-'));
  const api = await startApi({ EMAIL_VERIFICATION_REQUIRED: '1', MAIL_OUTBOX_DIR: outbox, APP_URL: 'http://localhost:5173' });
  const call = async (method, p, { token, body } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(api.url + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (/passwordHash|\$2[aby]\$\d\d\$/.test(text)) hashLeaks.push(`${method} ${p} (verification API)`);
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
  const mails = async (to) => {
    await sleep(400); // emails are sent in the background
    const out = [];
    for (const f of (await readdir(outbox)).sort()) {
      const m = JSON.parse(await readFile(path.join(outbox, f), 'utf8'));
      if (m.to === to) out.push(m);
    }
    return out;
  };
  const tokenOf = (m) => m?.text.match(/\/verify-email\?token=([0-9a-f]+)/)?.[1];
  const PW = 'E2eTest12345!';
  try {
    check('startup log says verification is required', /email verification is required/.test(api.log()), api.log().slice(-400));

    // ---- register -> email -> cannot sign in -> verify once -> sign in
    const email = `e2e_verify_${tag}@example.com`;
    const reg = await call('POST', '/api/auth/register', { body: { email, password: PW, name: `E2E verify ${tag}`, role: 'PATIENT' } });
    check('register 201 with verificationRequired, no token, no cookie',
      reg.status === 201 && reg.body.verificationRequired === true && !reg.body.token && !reg.headers.get('set-cookie'), reg.body);
    const sent = await mails(email);
    const token = tokenOf(sent[0]);
    check('one verification email with a link to APP_URL/verify-email', sent.length === 1 && /^http:\/\/localhost:5173\/verify-email\?token=/m.test(sent[0].text.split('\n').find((l) => l.includes('verify-email')) ?? ''), sent);
    check('link token is 64 random hex characters', /^[0-9a-f]{64}$/.test(token ?? ''), token?.length);
    if (db) {
      const u = await db.user.findUnique({ where: { email }, select: { emailVerifiedAt: true, emailVerifyTokenHash: true, emailVerifyExpiresAt: true } });
      const hours = (u.emailVerifyExpiresAt - Date.now()) / 3_600_000;
      check('DB stores only the SHA-256 of the token, expiring in 24 h',
        u.emailVerifiedAt === null && u.emailVerifyTokenHash === sha256(token) && u.emailVerifyTokenHash !== token && hours > 23.9 && hours <= 24, { ...u, hours });
    }
    const early = await call('POST', '/api/auth/login', { body: { email, password: PW } });
    check('sign in before verifying 403 EMAIL_NOT_VERIFIED', early.status === 403 && early.body.code === 'EMAIL_NOT_VERIFIED' && !early.body.token, early.body);
    check('wrong password for an unverified account is a plain 401 (reveals nothing)',
      (await call('POST', '/api/auth/login', { body: { email, password: 'Wrong12345!' } })).status === 401);

    const rKnown = await call('POST', '/api/auth/resend-verification', { body: { email } });
    const rUnknown = await call('POST', '/api/auth/resend-verification', { body: { email: `nobody_${tag}@example.com` } });
    check('resend: same 202 answer for a pending and an unknown email',
      rKnown.status === 202 && rUnknown.status === 202 && JSON.stringify(rKnown.body) === JSON.stringify(rUnknown.body), [rKnown.body, rUnknown.body]);
    check('resend right after registering: no second email (cooldown)', (await mails(email)).length === 1);
    check('nothing is sent to an unknown email', (await mails(`nobody_${tag}@example.com`)).length === 0);

    const v1 = await call('POST', '/api/auth/verify-email', { body: { token } });
    check('verify-email with the token 200', v1.status === 200 && v1.body.verified === true, v1.body);
    const v2 = await call('POST', '/api/auth/verify-email', { body: { token } });
    check('the same link a second time 400 (single use)', v2.status === 400 && v2.body.code === 'INVALID_TOKEN', v2.body);
    const after = await call('POST', '/api/auth/login', { body: { email, password: PW } });
    check('sign in after verifying 200', after.status === 200 && !!after.body.token, after.body);
    check('verified user gets the patient profile', (await call('GET', '/api/auth/me', { token: after.body.token })).body?.patientId);
    await call('POST', '/api/auth/resend-verification', { body: { email } });
    check('resend for a verified account sends nothing', (await mails(email)).length === 1);

    // ---- accounts that must never be held back
    const oldUser = await call('POST', '/api/auth/login', { body: { email: `e2e_patient_${tag}@example.com`, password: PW } });
    check('account created while verification was off still signs in', oldUser.status === 200 && !!oldUser.body.token, oldUser.body);
    const adminOn = await call('POST', '/api/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
    check('admin account (seeded / created by the operator) signs in', adminOn.status === 200, adminOn.body);

    // ---- expired link
    const email2 = `e2e_verify2_${tag}@example.com`;
    await call('POST', '/api/auth/register', { body: { email: email2, password: PW, name: `E2E verify2 ${tag}`, role: 'CAREGIVER' } });
    const token2 = tokenOf((await mails(email2))[0]);
    if (db) {
      await db.user.update({ where: { email: email2 }, data: { emailVerifyExpiresAt: new Date(Date.now() - 1000) } });
      const exp = await call('POST', '/api/auth/verify-email', { body: { token: token2 } });
      check('expired link (older than 24 h) 400', exp.status === 400 && exp.body.code === 'INVALID_TOKEN', exp.body);
      check('still cannot sign in after the expired link', (await call('POST', '/api/auth/login', { body: { email: email2, password: PW } })).status === 403);
      await db.user.update({ where: { email: email2 }, data: { emailVerifyExpiresAt: new Date(Date.now() - 61_000) } });
      check('resend after the cooldown 202', (await call('POST', '/api/auth/resend-verification', { body: { email: email2 } })).status === 202);
      const newer = await mails(email2);
      const token3 = tokenOf(newer[1]);
      check('a new link was emailed', newer.length === 2 && token3 && token3 !== token2, newer.length);
      check('the old link no longer works', (await call('POST', '/api/auth/verify-email', { body: { token: token2 } })).status === 400);
      check('the new link works', (await call('POST', '/api/auth/verify-email', { body: { token: token3 } })).status === 200);
    } else {
      log('database not reachable: expired-link checks skipped');
    }

    // ---- admin reset vouches for an unverified account
    const email3 = `e2e_verify3_${tag}@example.com`;
    await call('POST', '/api/auth/register', { body: { email: email3, password: PW, name: `E2E verify3 ${tag}`, role: 'DOCTOR' } });
    const row = (await call('GET', '/api/admin/users', { token: adminOn.body.token })).body.users.find((u) => u.email === email3);
    const rs = await call('POST', `/api/admin/users/${row?.id}/reset-password`, { token: adminOn.body.token });
    const tempLogin = await call('POST', '/api/auth/login', { body: { email: email3, password: rs.body?.temporaryPassword } });
    check('admin-reset account signs in without verifying (must change password)',
      tempLogin.status === 200 && tempLogin.body.user?.mustChangePassword === true, { status: tempLogin.status, user: tempLogin.body?.user });
  } finally {
    await api.stop();
    await rm(outbox, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (err) {
  fail++;
  console.error('\nE2E crashed:', err);
}
check('no response contained passwordHash or a bcrypt hash', hashLeaks.length === 0, hashLeaks);
await db?.$disconnect();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
