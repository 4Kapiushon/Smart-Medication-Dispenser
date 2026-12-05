/**
 * Dispenser simulator: pretends to be the physical device so the software can be developed and
 * demoed before the hardware exists. It uses ONLY the public device API (docs/device-api-contract.md),
 * exactly like the real firmware will.
 *
 *   DEVICE_KEY=dev_xxx npm run simulator
 *
 * Environment:
 *   API_URL                 default http://localhost:4000
 *   DEVICE_KEY              required (printed by `npm run seed`)
 *   POLL_SECONDS            default 10
 *   SIM_TAKE_PROBABILITY    default 0.8  (chance the "patient" confirms intake)
 *   SIM_TAKE_DELAY_SECONDS  default 5-20 as "min-max"
 */

const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const DEVICE_KEY = process.env.DEVICE_KEY;
const POLL_MS = Number(process.env.POLL_SECONDS ?? 10) * 1000;
const TAKE_PROBABILITY = Number(process.env.SIM_TAKE_PROBABILITY ?? 0.8);
const [DELAY_MIN, DELAY_MAX] = (process.env.SIM_TAKE_DELAY_SECONDS ?? '5-20').split('-').map(Number);

if (!DEVICE_KEY) {
  console.error('Set DEVICE_KEY (run `npm run seed` to get one).');
  process.exit(1);
}

interface Dose {
  doseId: string;
  scheduledAt: string;
  status: string;
  slot: string;
  amount: number;
  medication: string;
}

interface DeviceEvent {
  doseId: string;
  type: 'dispensed' | 'taken' | 'missed' | 'error';
  ts: string;
  errorCode?: string;
}

const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

let cache: Dose[] = []; // last schedule received: the device keeps working if the network drops
const handled = new Set<string>(); // doses already dispensed by this run
const queue: DeviceEvent[] = []; // events waiting to be uploaded (offline-safe)

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  return fetch(`${API_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'X-Device-Key': DEVICE_KEY!, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(8000),
  });
}

async function flushQueue(): Promise<void> {
  while (queue.length > 0) {
    const event = queue[0];
    try {
      const res = await call('/device/v1/events', { method: 'POST', body: event });
      if (res.status >= 500) throw new Error(`server error ${res.status}`);
      if (res.status >= 400) log(`event rejected (${res.status}), dropping: ${JSON.stringify(event)}`);
      else log(`uploaded ${event.type} for dose ${event.doseId.slice(0, 8)}`);
      queue.shift();
    } catch (err) {
      log(`offline? keeping ${queue.length} event(s) for later (${(err as Error).message})`);
      return;
    }
  }
}

function enqueue(event: Omit<DeviceEvent, 'ts'>): void {
  queue.push({ ...event, ts: new Date().toISOString() });
}

function dispense(dose: Dose): void {
  handled.add(dose.doseId);
  log(`DISPENSING ${dose.amount} x ${dose.medication} (${dose.slot}). Buzzer + LED on.`);
  enqueue({ doseId: dose.doseId, type: 'dispensed' });

  const delay = (DELAY_MIN + Math.random() * (DELAY_MAX - DELAY_MIN)) * 1000;
  setTimeout(() => {
    if (Math.random() < TAKE_PROBABILITY) {
      log(`patient confirmed intake of ${dose.medication}`);
      enqueue({ doseId: dose.doseId, type: 'taken' });
    } else {
      log(`patient did NOT confirm ${dose.medication} (server will mark it missed after the grace period)`);
    }
  }, delay);
}

async function tick(): Promise<void> {
  try {
    const hb = await call('/device/v1/heartbeat', { method: 'POST', body: { firmwareVersion: 'sim-0.1.0' } });
    if (hb.status === 401) {
      log('device key rejected (401). Check DEVICE_KEY.');
      return;
    }
    const res = await call('/device/v1/schedule?hours=48');
    if (res.status === 409) {
      // Not paired (or unpaired in the app): forget the old patient's schedule, never dispense from it.
      cache = [];
      log('device is not paired with a patient. Pair it in the app (POST /api/devices/pair).');
    } else if (res.ok) {
      const data = (await res.json()) as { doses: Dose[] };
      cache = data.doses;
    } else {
      log(`schedule request failed (${res.status}), using cached schedule`);
    }
  } catch (err) {
    log(`cannot reach server (${(err as Error).message}), using cached schedule`);
  }

  const now = Date.now();
  for (const dose of cache) {
    if (handled.has(dose.doseId)) continue;
    if (dose.status !== 'SCHEDULED') continue;
    if (new Date(dose.scheduledAt).getTime() <= now) dispense(dose);
  }
  await flushQueue();

  const next = cache.find((d) => !handled.has(d.doseId) && new Date(d.scheduledAt).getTime() > now);
  if (next) log(`next dose: ${next.medication} at ${new Date(next.scheduledAt).toLocaleString()}`);
}

log(`simulator started -> ${API_URL} (polling every ${POLL_MS / 1000}s)`);
void tick();
setInterval(() => void tick(), POLL_MS);
