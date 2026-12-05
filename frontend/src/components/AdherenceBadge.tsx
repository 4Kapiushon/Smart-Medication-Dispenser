import { t } from '../i18n';

/** Adherence badge: icon + text, colour never alone. */
export function AdherenceBadge({ percent }: { percent: number | null }) {
  if (percent === null) {
    return (
      <span className="inline-flex rounded-full border-2 border-gray-700 bg-gray-100 px-3 py-0.5 text-lg font-semibold">
        {t('care.noData')}
      </span>
    );
  }
  const style =
    percent >= 90
      ? { cls: 'border-green-800 bg-green-100 text-green-950', icon: '✓' }
      : percent >= 70
        ? { cls: 'border-amber-800 bg-amber-100 text-amber-950', icon: '!' }
        : { cls: 'border-red-800 bg-red-100 text-red-950', icon: '✕' };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border-2 px-3 py-0.5 text-lg font-bold ${style.cls}`}>
      <span aria-hidden="true">{style.icon}</span>
      {t('patient.adherencePercent', { percent })}
    </span>
  );
}
