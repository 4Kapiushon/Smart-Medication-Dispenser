import { useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { ApiError, errorMessage } from '../api/client';
import type { DoseStatus } from '../api/types';
import { t } from '../i18n';

// ---- buttons ---------------------------------------------------------------------------------

type Variant = 'primary' | 'secondary' | 'danger' | 'success';

const variants: Record<Variant, string> = {
  primary: 'bg-blue-900 text-white hover:bg-blue-800 border-blue-900',
  secondary: 'bg-white text-blue-900 hover:bg-blue-50 border-blue-900',
  danger: 'bg-red-800 text-white hover:bg-red-700 border-red-800',
  success: 'bg-green-800 text-white hover:bg-green-700 border-green-800',
};

function buttonClass(variant: Variant = 'primary', big = false) {
  return [
    'inline-flex items-center justify-center gap-2 rounded-xl border-2 font-semibold',
    'disabled:cursor-not-allowed disabled:opacity-60',
    big ? 'min-h-20 px-8 py-4 text-2xl w-full' : 'min-h-12 px-5 py-2 text-lg',
    variants[variant],
  ].join(' ');
}

export function Button({
  variant = 'primary',
  big = false,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; big?: boolean }) {
  return <button type={type} className={`${buttonClass(variant, big)} ${className}`} {...rest} />;
}

export function LinkButton({ variant = 'primary', className = '', ...rest }: LinkProps & { variant?: Variant }) {
  return <Link className={`${buttonClass(variant)} ${className}`} {...rest} />;
}

/** Two-step button for destructive actions: first click asks "Are you sure?". */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
  warning,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  warning?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="secondary" onClick={() => setAsking(true)} disabled={disabled}>
        {label}
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border-2 border-red-800 bg-red-50 p-3" role="alert">
      <p className="font-semibold">{t('action.areYouSure')}</p>
      {warning && <p>{warning}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="danger"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
        <Button variant="secondary" onClick={() => setAsking(false)}>
          {t('action.cancel')}
        </Button>
      </div>
    </div>
  );
}

// ---- layout ----------------------------------------------------------------------------------

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-4xl font-bold">{children}</h1>
      {sub && <p className="mt-2 text-xl text-gray-800">{sub}</p>}
    </div>
  );
}

export function Card({ children, className = '', label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={`rounded-2xl border-2 border-gray-800 bg-white p-5 ${className}`}>
      {children}
    </section>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-4 text-2xl font-bold">{children}</h2>;
}

// ---- messages --------------------------------------------------------------------------------

/** Shows an API error (with validation details) or a plain message string from the page itself. */
export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const issues = error instanceof ApiError ? error.issues : [];
  const message = typeof error === 'string' ? error : errorMessage(error);
  return (
    <div role="alert" className="my-3 rounded-xl border-2 border-red-800 bg-red-50 p-4 text-lg text-red-950">
      <p className="font-semibold">⚠ {message}</p>
      {issues.length > 0 && (
        <ul className="mt-2 list-disc pl-6">
          {issues.map((i, n) => (
            <li key={n}>
              {i.path ? <strong>{i.path}: </strong> : null}
              {i.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SuccessBox({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="my-3 rounded-xl border-2 border-green-800 bg-green-50 p-4 text-lg text-green-950">
      ✓ {children}
    </div>
  );
}

export function InfoBox({ children }: { children: ReactNode }) {
  return <div className="my-3 rounded-xl border-2 border-blue-900 bg-blue-50 p-4 text-lg">{children}</div>;
}

export function Loading() {
  return (
    <p role="status" className="py-6 text-xl">
      {t('app.loading')}
    </p>
  );
}

/** Shows loading / error for a query, then the children. */
export function QueryState({
  query,
  children,
}: {
  query: { isPending: boolean; error: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  if (query.isPending) return <Loading />;
  if (query.error) {
    return (
      <div>
        <ErrorBox error={query.error} />
        <Button variant="secondary" onClick={() => query.refetch()}>
          {t('app.retry')}
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}

// ---- form fields -----------------------------------------------------------------------------

const inputClass =
  'mt-1 block w-full min-h-12 rounded-lg border-2 border-gray-800 bg-white px-3 py-2 text-xl text-gray-950';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string, describedBy?: string) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="block text-lg font-semibold">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-base text-gray-700">
          {hint}
        </p>
      )}
      {children(id, hintId)}
    </div>
  );
}

export function TextField({
  label,
  hint,
  value,
  onChange,
  type = 'text',
  required,
  autoComplete,
  maxLength,
  minLength,
  min,
  max,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  /** Only an example. The label always stays visible: a placeholder never replaces it. */
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
  maxLength?: number;
  minLength?: number;
  min?: string | number;
  max?: string | number;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <input
          id={id}
          aria-describedby={describedBy}
          className={inputClass}
          type={type}
          value={value}
          required={required}
          autoComplete={autoComplete}
          maxLength={maxLength}
          minLength={minLength}
          min={min}
          max={max}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

function EyeIcon({ crossed }: { crossed: boolean }) {
  // stroke="currentColor": stays visible in Windows high-contrast mode
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {crossed && <path d="M3 3l18 18" />}
    </svg>
  );
}

/**
 * Password input with a show/hide button inside the field. Hidden by default. The button is a real
 * <button> (Tab + Enter/Space) whose accessible name says what it will do: "Show password" / "Hide password".
 */
export function PasswordField({
  label,
  hint,
  value,
  onChange,
  required,
  autoComplete,
  maxLength,
  minLength,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  autoComplete: 'current-password' | 'new-password';
  maxLength?: number;
  minLength?: number;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <div className="relative">
          <input
            id={id}
            aria-describedby={describedBy}
            className={`${inputClass} pr-16`}
            type={shown ? 'text' : 'password'}
            value={value}
            required={required}
            autoComplete={autoComplete}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={maxLength}
            minLength={minLength}
            onChange={(e) => onChange(e.target.value)}
          />
          <button
            type="button"
            aria-controls={id}
            onClick={() => setShown((v) => !v)}
            className="absolute top-1/2 right-1 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-lg text-gray-900 hover:bg-gray-100"
          >
            <EyeIcon crossed={shown} />
            <span className="sr-only">{shown ? t('auth.hidePassword') : t('auth.showPassword')}</span>
          </button>
        </div>
      )}
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  hint,
  value,
  onChange,
  options,
}: {
  label: string;
  hint?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <select
          id={id}
          aria-describedby={describedBy}
          className={inputClass}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 text-lg">
      <input
        type="checkbox"
        className="h-7 w-7 accent-blue-900"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

// ---- status badge ----------------------------------------------------------------------------

const statusStyle: Record<DoseStatus, { cls: string; icon: string }> = {
  SCHEDULED: { cls: 'bg-gray-100 text-gray-950 border-gray-700', icon: '○' },
  DISPENSED: { cls: 'bg-blue-100 text-blue-950 border-blue-900', icon: '➜' },
  TAKEN: { cls: 'bg-green-100 text-green-950 border-green-800', icon: '✓' },
  MISSED: { cls: 'bg-red-100 text-red-950 border-red-800', icon: '✕' },
  SKIPPED: { cls: 'bg-gray-100 text-gray-950 border-gray-700', icon: '–' },
  ERROR: { cls: 'bg-amber-100 text-amber-950 border-amber-800', icon: '⚠' },
};

/** Colour + icon + word, so the status never depends on colour alone. */
export function StatusBadge({ status }: { status: DoseStatus }) {
  const s = statusStyle[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border-2 px-3 py-0.5 text-lg font-semibold whitespace-nowrap ${s.cls}`}
    >
      <span aria-hidden="true">{s.icon}</span>
      {t(`status.${status}`)}
    </span>
  );
}
