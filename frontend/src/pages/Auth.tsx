import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../api/client';
import { useLogin, useRegister, useResendVerification, useVerifyEmail } from '../api/hooks';
import type { Role } from '../api/types';
import { homeFor } from '../lib/roles';
import { Button, ErrorBox, PasswordField, SelectField, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';
import { allTimeZones, browserTimeZone } from '../lib/time';

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <header className="bg-blue-950 px-4 py-4 text-white">
        <p className="mx-auto max-w-xl text-2xl font-bold">
          <span aria-hidden="true">💊 </span>
          {t('app.name')}
        </p>
      </header>
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
        <div className="rounded-2xl border-2 border-gray-800 bg-white p-6">
          <h1 className="mb-6 text-4xl font-bold">{title}</h1>
          {children}
        </div>
      </main>
      <footer className="border-t-2 border-gray-800 bg-gray-100">
        <p className="mx-auto max-w-xl px-4 py-4 text-base">{t('app.disclaimer')}</p>
      </footer>
    </div>
  );
}

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    login.mutate(
      { email: email.trim(), password },
      {
        onSuccess: (data) => navigate(from && from !== '/' ? from : homeFor(data.user.role), { replace: true }),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
            navigate('/check-email', { state: { email: email.trim(), reason: 'notVerified' } satisfies CheckEmailState });
          }
        },
      },
    );
  }

  return (
    <AuthShell title={t('auth.loginTitle')}>
      <form onSubmit={submit}>
        <TextField label={t('auth.email')} type="email" value={email} onChange={setEmail} required autoComplete="email" />
        <PasswordField
          label={t('auth.password')}
          value={password}
          onChange={setPassword}
          required
          autoComplete="current-password"
        />
        <ErrorBox error={login.error} />
        <Button type="submit" big disabled={login.isPending}>
          {login.isPending ? t('auth.loggingIn') : t('auth.login')}
        </Button>
      </form>
      <p className="mt-6 text-lg">
        {t('auth.noAccount')}{' '}
        <Link to="/register" className="font-semibold text-blue-900 underline">
          {t('auth.goRegister')}
        </Link>
      </p>
    </AuthShell>
  );
}

const ROLES: Exclude<Role, 'ADMIN'>[] = ['PATIENT', 'CAREGIVER', 'DOCTOR'];

export function RegisterPage() {
  const register = useRegister();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Exclude<Role, 'ADMIN'>>('PATIENT');
  const [timezone, setTimezone] = useState(browserTimeZone());

  function submit(e: FormEvent) {
    e.preventDefault();
    register.mutate(
      { name: name.trim(), email: email.trim(), password, role, ...(role === 'PATIENT' ? { timezone } : {}) },
      {
        onSuccess: (data) =>
          'verificationRequired' in data
            ? navigate('/check-email', { replace: true, state: { email: data.email, reason: 'sent' } satisfies CheckEmailState })
            : navigate(homeFor(data.user.role), { replace: true }),
      },
    );
  }

  return (
    <AuthShell title={t('auth.registerTitle')}>
      <form onSubmit={submit}>
        <fieldset className="mb-4">
          <legend className="text-lg font-semibold">{t('auth.role')}</legend>
          <div className="mt-2 flex flex-col gap-2">
            {ROLES.map((r) => (
              <label
                key={r}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${
                  role === r ? 'border-blue-900 bg-blue-50' : 'border-gray-400'
                }`}
              >
                <input
                  type="radio"
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="mt-1 h-6 w-6 accent-blue-900"
                />
                <span>
                  <span className="block text-xl font-semibold">{t(`role.${r}`)}</span>
                  <span className="block text-base">{t(`role.${r}.hint`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <TextField label={t('auth.name')} value={name} onChange={setName} required maxLength={100} autoComplete="name" />
        <TextField label={t('auth.email')} type="email" value={email} onChange={setEmail} required autoComplete="email" />
        <PasswordField
          label={t('auth.password')}
          hint={t('auth.passwordHint')}
          value={password}
          onChange={setPassword}
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
        />
        {role === 'PATIENT' && (
          <SelectField
            label={t('auth.timezone')}
            hint={t('auth.timezoneHint')}
            value={timezone}
            onChange={setTimezone}
            options={allTimeZones().map((z) => ({ value: z, label: z }))}
          />
        )}
        <ErrorBox error={register.error} />
        <Button type="submit" big disabled={register.isPending}>
          {register.isPending ? t('auth.registering') : t('auth.register')}
        </Button>
      </form>
      <p className="mt-6 text-lg">
        {t('auth.haveAccount')}{' '}
        <Link to="/login" className="font-semibold text-blue-900 underline">
          {t('auth.goLogin')}
        </Link>
      </p>
    </AuthShell>
  );
}

interface CheckEmailState {
  email: string;
  /** sent = just registered; notVerified = tried to sign in before confirming */
  reason: 'sent' | 'notVerified';
}

/** After registering (or signing in too early) while email verification is required. */
export function CheckEmailPage() {
  const state = useLocation().state as CheckEmailState | null;
  const resend = useResendVerification();
  const [email, setEmail] = useState(state?.email ?? '');

  function submit(e: FormEvent) {
    e.preventDefault();
    resend.mutate(email.trim());
  }

  return (
    <AuthShell title={t('auth.checkEmailTitle')}>
      {state?.email && (
        <p className="mb-3 text-xl">
          {t(state.reason === 'notVerified' ? 'auth.checkEmailNotVerified' : 'auth.checkEmailSent', { email: state.email })}
        </p>
      )}
      <p className="mb-6 text-lg">{t('auth.checkEmailExpiry')}</p>
      <form onSubmit={submit}>
        {!state?.email && (
          <TextField label={t('auth.email')} type="email" value={email} onChange={setEmail} required autoComplete="email" />
        )}
        <div aria-live="polite">{resend.isSuccess && <SuccessBox>{t('auth.resent')}</SuccessBox>}</div>
        <ErrorBox error={resend.error} />
        <Button type="submit" variant="secondary" disabled={resend.isPending}>
          {resend.isPending ? t('auth.resending') : t('auth.resend')}
        </Button>
      </form>
      <p className="mt-6 text-lg">
        <Link to="/login" className="font-semibold text-blue-900 underline">
          {t('auth.goLogin')}
        </Link>
      </p>
    </AuthShell>
  );
}

/**
 * The link from the email: /verify-email?token=... The token is sent only when the user presses the button,
 * so mail scanners that open links cannot use up the single-use link.
 */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const verify = useVerifyEmail();

  return (
    <AuthShell title={t('auth.verifyTitle')}>
      {!token ? (
        <ErrorBox error={t('auth.verifyMissing')} />
      ) : verify.isSuccess ? (
        <SuccessBox>{t('auth.verified')}</SuccessBox>
      ) : (
        <>
          <p className="mb-6 text-xl">{t('auth.verifyIntro')}</p>
          <ErrorBox error={verify.error} />
          <Button big disabled={verify.isPending} onClick={() => verify.mutate(token)}>
            {verify.isPending ? t('auth.verifying') : t('auth.verifyButton')}
          </Button>
        </>
      )}
      <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-lg">
        <Link to="/login" className="font-semibold text-blue-900 underline">
          {t('auth.goLogin')}
        </Link>
        {(!token || verify.isError) && (
          <Link to="/check-email" className="font-semibold text-blue-900 underline">
            {t('auth.resend')}
          </Link>
        )}
      </p>
    </AuthShell>
  );
}
