import type { DeviceInfo } from '../api/types';
import { t } from '../i18n';
import { formatAgo } from '../lib/time';

const styles = {
  online: { cls: 'border-green-800 bg-green-100 text-green-950', icon: '✓' },
  offline: { cls: 'border-red-800 bg-red-100 text-red-950', icon: '✕' },
  unpaired: { cls: 'border-gray-700 bg-gray-100 text-gray-950', icon: '–' },
} as const;

function label(d: DeviceInfo): string {
  if (!d.paired) return t('device.noneShort');
  if (d.status === 'online') return t('device.online');
  return d.secondsSinceSeen === null ? t('device.offlineNever') : t('device.offlineAgo', { ago: formatAgo(d.secondsSinceSeen) });
}

/**
 * "Online" / "Offline (last seen 5 min ago)" / "No dispenser paired". The server decides online or offline;
 * this only shows it. Icon + words + a dark border, so it never depends on colour alone and stays readable
 * in Windows high-contrast mode (where background colours are removed). Refreshes with useDevice's polling.
 */
export function DeviceBadge({ device }: { device: DeviceInfo }) {
  const s = styles[device.status];
  return (
    <span
      data-testid="device-badge"
      data-status={device.status}
      className={`inline-flex items-center gap-2 rounded-full border-2 px-4 py-1 text-xl font-bold ${s.cls}`}
    >
      <span className="sr-only">{t('device.badgeLabel')}: </span>
      <span aria-hidden="true">{s.icon}</span>
      {label(device)}
    </span>
  );
}
