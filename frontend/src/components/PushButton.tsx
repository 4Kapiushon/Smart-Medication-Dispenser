import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { errorMessage } from '../api/client';
import { usePushPublicKey } from '../api/hooks';
import { t, type MessageKey } from '../i18n';
import { getPushState, turnPushOff, turnPushOn, type PushState } from '../lib/push';
import { Button, ErrorBox, InfoBox } from './ui';

const stateText: Record<Exclude<PushState, 'loading' | 'off'>, MessageKey> = {
  on: 'push.on',
  blocked: 'push.blocked',
  unsupported: 'push.unsupported',
  iosInstall: 'push.iosInstall',
  noWorker: 'push.noWorker',
  serverOff: 'push.serverOff',
};

/** "Turn on phone notifications" with a clear state: unsupported, blocked, on, ... */
export function PushButton() {
  const publicKey = usePushPublicKey();
  const qc = useQueryClient();
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (publicKey.isPending) return;
    let live = true;
    getPushState(publicKey.data ?? null)
      .then((s) => live && setState(s))
      .catch((err) => {
        if (!live) return;
        setState('off');
        setError(errorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [publicKey.isPending, publicKey.data]);

  async function run(action: () => Promise<PushState>) {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
    } catch (err) {
      // e.g. the browser's push service is not reachable
      setError(err instanceof Error && !('status' in err) ? t('push.failed', { reason: err.message }) : errorMessage(err));
    } finally {
      setBusy(false);
      // the settings card shows how many devices are subscribed
      void qc.invalidateQueries({ queryKey: ['notificationSettings'] });
    }
  }

  return (
    <div>
      <p role="status" className="mb-3 text-xl font-semibold" data-push-state={state}>
        {state === 'loading' ? t('app.loading') : state === 'off' ? t('push.off') : `${state === 'on' ? '✓ ' : ''}${t(stateText[state])}`}
      </p>
      {state === 'off' && (
        <Button big disabled={busy} onClick={() => run(() => turnPushOn(publicKey.data!))}>
          🔔 {busy ? t('action.saving') : t('push.turnOn')}
        </Button>
      )}
      {state === 'on' && (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => run(async () => (await turnPushOff(), 'off'))}>
            {t('push.turnOff')}
          </Button>
        </div>
      )}
      {error && <ErrorBox error={error} />}
      <InfoBox>
        <strong>{t('push.iphoneTitle')}</strong> {t('push.iphoneHelp')}
      </InfoBox>
    </div>
  );
}
