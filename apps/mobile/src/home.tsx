import type { FieldForm, FieldProject } from '@climact/core';
import { type Definition, definitionSchema, labelIn } from '@climact/forms';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler } from 'react-native';
import { useFormatter, useLocale, useTranslations } from 'use-intl';
import { LanguageButton, StartingScreen } from './screens';
import type { Account } from './session';
import type { Storage } from './storage';
import { type SavedWork, savedWork, type SyncProblem, update } from './sync';
import { Alert, Button, Heading, Row, Screen, Text, Title } from './ui';

const useName = () => {
  const locale = useLocale();
  return ({ name, name_ar }: { name: string; name_ar: string | null }) => (locale === 'ar' && name_ar) || name;
};

/** Shows what is stored at once, and brings what is new behind it. */
function useWork(client: SupabaseClient, storage: Storage, account: Account) {
  const language = useLocale();
  const [saved, setSaved] = useState<SavedWork | null>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SyncProblem | null>(null);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const show = () => void savedWork(storage).then(setSaved, () => setSaved(null));
    setProblem(await update(client, storage, account, language, show));
    setBusy(false);
    running.current = false;
  }, [client, storage, account, language]);

  useEffect(() => {
    void savedWork(storage).catch(() => null).then((found) => {
      setSaved(found);
      return refresh();
    });
    const subscription = AppState.addEventListener('change', (state) => void (state === 'active' && refresh()));
    return () => subscription.remove();
  }, [storage, refresh]);
  return { saved, busy, problem, refresh };
}

type Props = { client: SupabaseClient; storage: Storage; account: Account; onSignIn: () => void; onSignOut: () => void };

export function Home({ client, storage, account, onSignIn, onSignOut }: Props) {
  const t = useTranslations();
  const format = useFormatter();
  const nameOf = useName();
  const { saved, busy, problem, refresh } = useWork(client, storage, account);
  const [open, setOpen] = useState<{ project?: string; form?: string }>({});
  const project = saved?.work.projects.find(({ id }) => id === open.project);
  const form = project?.forms.find(({ id }) => id === open.form);
  const back = useCallback(() => setOpen((now) => (now.form ? { project: now.project } : {})), []);

  useEffect(() => {
    if (!project) return; // on the first page the phone's own button leaves the app
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [project, back]);

  if (saved === undefined) return <StartingScreen />;
  if (form) return <FormScreen key={form.version_id} form={form} storage={storage} ready={!busy} onBack={back} />;
  if (project) return <ProjectScreen project={project} onForm={(id) => setOpen({ project: project.id, form: id })} onBack={back} />;

  const { organizations, projects } = saved?.work ?? { organizations: [], projects: [] };
  return (
    <Screen list>
      <Title>{t('projects.title')}</Title>
      {problem === 'ended' && (
        <>
          <Alert>{t('mobile.signInAgain')}</Alert>
          <Button label={t('mobile.signInButton')} onPress={onSignIn} />
        </>
      )}
      {problem && problem !== 'ended' && <Alert>{t(`mobile.syncProblems.${problem}`)}</Alert>}
      {!saved && !busy && <Text>{t('mobile.notUpdated')}</Text>}
      {projects.map((one) => (
        <Row
          key={one.id}
          title={nameOf(one)}
          text={[one.code, ...organizations.filter(({ id }) => id === one.organization_id).map(nameOf)].join(' · ')}
          onPress={() => setOpen({ project: one.id })}
        />
      ))}
      {organizations.map((one) => one.blocked && <Row key={one.id} title={nameOf(one)} text={t(`organizations.blocked.${one.blocked}`)} />)}
      {saved && !projects.length && !organizations.some(({ blocked }) => blocked) && <Text>{t('projects.noneForYou')}</Text>}
      {problem !== 'ended' && <Button label={busy ? t('mobile.updating') : t('mobile.update')} busy={busy} onPress={() => void refresh()} />}
      {saved && (
        <Text tone="muted">{t('mobile.updatedAt', { date: format.dateTime(new Date(saved.at), { dateStyle: 'medium', timeStyle: 'short' }) })}</Text>
      )}
      <Text tone="muted">
        {t('mobile.signedInAs')} {account.email}. {t('mobile.encrypted')}
      </Text>
      <LanguageButton />
      <Button quiet label={t('auth.account.signOut')} onPress={onSignOut} />
    </Screen>
  );
}

function ProjectScreen({ project, onForm, onBack }: { project: FieldProject; onForm: (id: string) => void; onBack: () => void }) {
  const t = useTranslations();
  const format = useFormatter();
  const nameOf = useName();
  return (
    <Screen list>
      <Title>{nameOf(project)}</Title>
      <Heading>{t('forms.title')}</Heading>
      {!project.forms.length && <Text>{t('mobile.noForms')}</Text>}
      {project.forms.map((form) => (
        <Row
          key={form.id}
          title={nameOf(form)}
          text={t('forms.publishedOn', { version: form.version, date: format.dateTime(new Date(form.published_at), { dateStyle: 'long' }) })}
          onPress={() => onForm(form.id)}
        />
      ))}
      <Heading>{t('sites.title')}</Heading>
      {!project.sites.length && <Text>{t('mobile.noSites')}</Text>}
      {project.sites.map((site) => (
        <Row key={site.id} title={nameOf(site)} text={site.code} />
      ))}
      <Button quiet label={t('mobile.cancel')} onPress={onBack} />
    </Screen>
  );
}

function FormScreen({ form, storage, ready, onBack }: { form: FieldForm; storage: Storage; ready: boolean; onBack: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const nameOf = useName();
  const [definition, setDefinition] = useState<Definition | 'missing' | 'unreadable'>();
  useEffect(() => {
    // Looks again when an update is over: the questions may have come with it.
    void storage.definition(form.version_id).then(
      (text) => setDefinition(text ? (definitionSchema.safeParse(JSON.parse(text)).data ?? 'unreadable') : 'missing'),
      () => setDefinition('unreadable'),
    );
  }, [storage, form.version_id, ready]);
  return (
    <Screen list>
      <Title>{nameOf(form)}</Title>
      {definition === 'missing' && <Alert>{t('mobile.questionsMissing')}</Alert>}
      {definition === 'unreadable' && <Alert>{t('mobile.questionsUnreadable')}</Alert>}
      {typeof definition === 'object' &&
        definition.questions.map((question) => (
          <Row
            key={question.key}
            title={labelIn(question.label, locale)}
            text={[
              t(`forms.types.${question.type}`),
              ...(question.required ? [t('forms.required')] : []),
              ...(question.showIf ? [t('forms.conditional')] : []),
              ...question.options.map((option) => labelIn(option.label, locale)),
            ].join(' · ')}
          />
        ))}
      <Button quiet label={t('mobile.cancel')} onPress={onBack} />
    </Screen>
  );
}
