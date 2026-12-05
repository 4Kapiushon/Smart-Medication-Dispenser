import { useState, type FormEvent } from 'react';
import { useChangePassword, useMe } from '../api/hooks';
import { Button, Card, ErrorBox, LinkButton, PageTitle, SectionTitle, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';

/** Account settings for every role: change the sign-in password. */
export default function AccountPage() {
  const change = useChangePassword();
  const mustChange = useMe().data?.user.mustChangePassword ?? false;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [mismatch, setMismatch] = useState(false);

  // typing again hides the previous success or error message
  const edit = (set: (v: string) => void) => (v: string) => {
    change.reset();
    setMismatch(false);
    set(v);
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== repeat) {
      setMismatch(true);
      return;
    }
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setRepeat('');
        },
      },
    );
  }

  return (
    <div>
      <PageTitle sub={t('account.intro')}>{t('account.title')}</PageTitle>
      {mustChange && (
        <div className="mb-6 rounded-2xl border-4 border-amber-700 bg-amber-50 p-5 text-xl font-semibold">
          ⚠ {t('account.mustChange')}
        </div>
      )}
      <Card label={t('account.changePassword')}>
        <SectionTitle>{t('account.changePassword')}</SectionTitle>
        <form onSubmit={submit} className="max-w-xl">
          <TextField
            label={t('account.currentPassword')}
            type="password"
            required
            autoComplete="current-password"
            maxLength={72}
            value={current}
            onChange={edit(setCurrent)}
          />
          <TextField
            label={t('account.newPassword')}
            hint={t('account.newPasswordHint')}
            type="password"
            required
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            value={next}
            onChange={edit(setNext)}
          />
          <TextField
            label={t('account.repeatPassword')}
            type="password"
            required
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            value={repeat}
            onChange={edit(setRepeat)}
          />
          <ErrorBox error={mismatch ? t('account.mismatch') : change.error} />
          {change.isSuccess && (
            <>
              <SuccessBox>{t('account.saved')}</SuccessBox>
              <LinkButton to="/" className="mb-4">
                {t('account.continue')}
              </LinkButton>
            </>
          )}
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? t('account.saving') : t('account.save')}
          </Button>
        </form>
      </Card>
    </div>
  );
}
