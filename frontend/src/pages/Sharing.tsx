import { useState, type FormEvent } from 'react';
import { useCareLinks, useCreateInvite, useRemoveCareLink } from '../api/hooks';
import { ScopedTitle } from '../components/ScopedTitle';
import { Button, Card, Checkbox, ConfirmButton, ErrorBox, QueryState, SectionTitle, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';
import { formatDateTime } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

export default function SharingPage() {
  const { patientId, timezone } = usePatientScope();
  const links = useCareLinks(patientId);
  const invite = useCreateInvite(patientId);
  const remove = useRemoveCareLink(patientId);
  const [relation, setRelation] = useState('');
  const [canEdit, setCanEdit] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    invite.mutate({ relation: relation.trim() || 'caregiver', canEdit });
  }

  return (
    <div>
      <ScopedTitle sub={t('share.intro')}>{t('share.title')}</ScopedTitle>

      <Card className="mb-6">
        <form onSubmit={submit}>
          <TextField
            label={t('share.relation')}
            hint={t('share.relationHint')}
            value={relation}
            onChange={setRelation}
            maxLength={50}
          />
          <Checkbox label={t('share.canEdit')} checked={canEdit} onChange={setCanEdit} />
          <ErrorBox error={invite.error} />
          <Button type="submit" className="mt-3" disabled={invite.isPending}>
            {invite.isPending ? t('action.saving') : t('share.create')}
          </Button>
        </form>
        {invite.data && (
          <SuccessBox>
            {t('share.code')}:{' '}
            <strong className="font-mono text-3xl tracking-widest">{invite.data.inviteCode}</strong>
            <span className="mt-2 block">
              {t('share.codeNote', { date: formatDateTime(invite.data.inviteExpiresAt, timezone) })}
            </span>
          </SuccessBox>
        )}
      </Card>

      <section>
        <SectionTitle>{t('share.links')}</SectionTitle>
        <ErrorBox error={remove.error} />
        <QueryState query={links}>
          {links.data && links.data.length === 0 ? (
            <p className="text-xl">{t('share.none')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {links.data?.map((link) => (
                <li key={link.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-gray-800 p-4">
                  <div className="mr-auto">
                    <p className="text-xl font-semibold">
                      {link.member ? `${link.member.name} · ${t(`role.${link.member.role}`)}` : t('share.unknownMember')}
                    </p>
                    <p className="text-lg">
                      {link.relation} · {link.canEdit ? t('share.canEditYes') : t('share.canEditNo')}
                      {link.status === 'PENDING' && <> · {t('share.pending')}</>}
                    </p>
                  </div>
                  <ConfirmButton
                    label={t('action.remove')}
                    confirmLabel={t('action.confirmRemove')}
                    disabled={remove.isPending}
                    onConfirm={() => remove.mutate(link.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </section>
    </div>
  );
}
