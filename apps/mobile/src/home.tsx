import type { FieldForm, FieldProject, Sent } from '@climact/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Alert as Dialog, AppState, BackHandler } from 'react-native';
import { useFormatter, useLocale, useTranslations } from 'use-intl';
import { type DraftKeeper, draftKeeper } from './draft';
import { FillScreen, loadDefinition } from './fill';
import { useName } from './names';
import { LanguageButton, StartingScreen } from './screens';
import type { Account } from './session';
import type { Storage, Submission } from './storage';
import { savedSent, type SavedWork, savedWork, type SyncProblem, update } from './sync';
import { Alert, Button, Group, Heading, Row, Screen, Text, Title } from './ui';

const firstPause = 30_000; // milliseconds, twice as long after each attempt
const longestPause = 15 * 60_000;

/** Shows what is stored at once, sends what is finished, and brings what is new. Tries again by itself while the app is in front. */
function useWork(client: SupabaseClient, storage: Storage, account: Account, onSent: () => void) {
  const language = useLocale();
  const [saved, setSaved] = useState<SavedWork | null>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SyncProblem | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pause = useRef(firstPause);
  const left = useRef(false);

  const refresh = useCallback(async function run(): Promise<void> {
    if (running.current) return void (again.current = true);
    clearTimeout(timer.current);
    running.current = true;
    setBusy(true);
    const show = () => void savedWork(storage).then(setSaved, () => setSaved(null));
    const trouble = await update(client, storage, account, language, show);
    setProblem(trouble);
    onSent();
    setBusy(false);
    running.current = false;
    if (left.current) return;
    if (again.current) {
      again.current = false;
      return run(); // something was finished meanwhile
    }
    if (trouble !== 'offline' && trouble !== 'unavailable') return void (pause.current = firstPause);
    timer.current = setTimeout(() => void (AppState.currentState === 'active' && run()), pause.current);
    pause.current = Math.min(2 * pause.current, longestPause);
  }, [client, storage, account, language, onSent]);

  useEffect(() => {
    left.current = false;
    void savedWork(storage).catch(() => null).then((found) => {
      setSaved(found);
      return refresh();
    });
    const subscription = AppState.addEventListener('change', (state) => void (state === 'active' && refresh()));
    return () => {
      left.current = true;
      subscription.remove();
      clearTimeout(timer.current);
    };
  }, [storage, refresh]);
  return { saved, busy, problem, refresh };
}

/** Asks before something that cannot be taken back. */
function useQuestion() {
  const t = useTranslations('mobile');
  return (title: string, text: string, onYes: () => void) =>
    Dialog.alert(title, text, [
      { text: t('cancel'), style: 'cancel' },
      { text: title, style: 'destructive', onPress: onYes },
    ]);
}

const canOpen = (one: Submission) => one.reason === 'site' || one.reason === 'invalid' || one.reason === 'forbidden';
type KeptProps = { kept: Submission[]; busy: boolean; onOpen: (one: Submission) => void; onReopen: (one: Submission) => void; onDiscard: (one: Submission) => void };
/** What was filled in here and not sent, also for a form that is no longer listed. */
function Kept({ kept, busy, onOpen, onReopen, onDiscard }: KeptProps) {
  const t = useTranslations('mobile');
  const format = useFormatter();
  const nameOf = useName();
  const ask = useQuestion();
  if (!kept.length) return null;
  return (
    <>
      <Heading>{t('unsent')}</Heading>
      {kept.map((one) => {
        const title = nameOf(JSON.parse(one.title));
        const date = format.dateTime(new Date(one.changed_at), { dateStyle: 'medium', timeStyle: 'short' });
        return (
          <Group key={one.id}>
            <Row
              title={title}
              text={[t(`states.${one.state}`), one.reason && t(`refused.${one.reason}`), t('changedAt', { date })].filter(Boolean).join('\n')}
              onPress={
                one.state === 'draft' ? () => onOpen(one)
                : one.state === 'refused' && canOpen(one) ? () => onReopen(one)
                // Not while it may be on its way: the website would have one version and the phone another.
                : one.state === 'waiting' && !busy ? () => ask(t('change'), t('changeText'), () => onReopen(one))
                : undefined
              }
            />
            {one.state === 'draft' && <Button quiet label={t('discard')} hint={`${title} · ${date}`} onPress={() => ask(t('discard'), t('discardText'), () => onDiscard(one))} />}
            {one.state === 'refused' && <Button quiet label={t('remove')} hint={`${title} · ${date}`} onPress={() => ask(t('remove'), t('removeText'), () => onDiscard(one))} />}
          </Group>
        );
      })}
    </>
  );
}

/** What the website has, with what became of it. Returned answers can be corrected here. */
function SentList({ sent, onCorrect }: { sent: Sent[]; onCorrect: (one: Sent) => void }) {
  const t = useTranslations();
  const format = useFormatter();
  const nameOf = useName();
  if (!sent.length) return null;
  const returned = (one: Sent) => Number(one.status === 'returned');
  return (
    <>
      <Heading>{t('mobile.sent')}</Heading>
      {sent.toSorted((a, b) => returned(b) - returned(a) || b.collected_at.localeCompare(a.collected_at)).map((one) => (
        <Row
          key={one.id}
          title={nameOf(one)}
          text={[
            t(`submissions.statuses.${one.status}`),
            one.note && t('mobile.note', { note: one.note }),
            one.status === 'returned' && t('mobile.correct'),
            t('mobile.collectedOn', { date: format.dateTime(new Date(one.collected_at), { dateStyle: 'medium', timeStyle: 'short' }) }),
          ].filter(Boolean).join('\n')}
          onPress={one.status === 'returned' ? () => onCorrect(one) : undefined}
        />
      ))}
    </>
  );
}

type Props = { client: SupabaseClient; storage: Storage; account: Account; onSignIn: () => void; onSignOut: () => void };

export function Home({ client, storage, account, onSignIn, onSignOut }: Props) {
  const t = useTranslations();
  const format = useFormatter();
  const nameOf = useName();
  const ask = useQuestion();
  const [open, setOpen] = useState<{ project?: string; form?: string; draft?: DraftKeeper }>({});
  const [kept, setKept] = useState<Submission[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);
  const [failed, setFailed] = useState(false);
  const count = useCallback(
    () => Promise.all([storage.submissions(account.id).then(setKept), savedSent(storage).then(setSent)]).then(() => {}, () => setFailed(true)),
    [storage, account.id],
  );
  const { saved, busy, problem, refresh } = useWork(client, storage, account, count);
  const project = saved?.work.projects.find(({ id }) => id === open.project);
  const form = project?.forms.find(({ id }) => id === open.form);
  const { draft } = open;
  const inside = !!project || !!draft;

  useEffect(() => void count(), [count]);
  const back = useCallback(async () => {
    await draft?.close();
    if (draft) await count();
    setOpen((now) => {
      if (now.draft !== draft) return now; // pressed twice
      return draft ? { project: now.project, form: now.form } : now.form ? { project: now.project } : {};
    });
  }, [draft, count]);

  const fill = (one: Submission) => setOpen((now) => ({ ...now, draft: draftKeeper(storage, account.id, one) }));
  const start = (within: FieldProject, { id, version_id, name, name_ar }: FieldForm) =>
    fill({
      id: randomUUID(), project: within.id, form: id, version: version_id, title: JSON.stringify({ name, name_ar }),
      site: null, answers: '{}', state: 'draft', changed_at: '', corrects: null, reason: null,
    });
  const correct = (one: Sent) => {
    const draft: Submission = {
      id: one.id, project: one.project_id, form: one.form_id, version: one.version_id, title: JSON.stringify({ name: one.name, name_ar: one.name_ar }),
      site: one.site, answers: JSON.stringify(one.answers), state: 'draft', changed_at: '', corrects: one.revision, reason: null,
    };
    change(storage.correct(account.id, draft, one.collected_at), () => fill(draft));
  };
  const change = (work: Promise<void>, then?: () => void) => {
    setFailed(false);
    void work.then(count).then(then, () => setFailed(true));
  };
  const actions = {
    busy,
    onOpen: fill,
    onReopen: (one: Submission) => change(storage.reopen(one.id), () => fill({ ...one, state: 'draft', reason: null })),
    onDiscard: (one: Submission) => change(storage.discard(one.id)),
  };
  const leave = () => {
    if (!kept.length) return onSignOut();
    ask(t('auth.account.signOut'), t('mobile.signOutText', { count: kept.length }), onSignOut);
  };

  useEffect(() => {
    if (!inside) return; // on the first page the phone's own button leaves the app
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void back();
      return true;
    });
    return () => subscription.remove();
  }, [inside, back]);

  if (saved === undefined) return <StartingScreen />;
  const leaveOne = () => void back();
  if (draft)
    return (
      <FillScreen
        key={draft.first.id}
        storage={storage}
        draft={draft}
        project={saved?.work.projects.find(({ id }) => id === draft.first.project)}
        onDone={() => void back().then(refresh)}
        onBack={leaveOne}
      />
    );
  const trouble = failed && <Alert>{t('mobile.notFinished')}</Alert>;
  if (project && form)
    return (
      <FormScreen key={form.version_id} form={form} storage={storage} ready={!busy} onFill={() => start(project, form)} onBack={leaveOne}>
        {trouble}
        <Kept kept={kept.filter((one) => one.form === form.id)} {...actions} />
      </FormScreen>
    );
  if (project) return <ProjectScreen project={project} onForm={(id) => setOpen({ project: project.id, form: id })} onBack={leaveOne} />;

  // One that is being corrected, or whose photos are on their way, is in the list above.
  const notHere = sent.filter((one) => !kept.some(({ id, state }) => id === one.id && (state === 'draft' || state === 'waiting' || one.status !== 'returned')));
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
      {trouble}
      <Kept kept={kept} {...actions} />
      <SentList sent={notHere} onCorrect={correct} />
      {kept.length + notHere.length > 0 && projects.length > 0 && <Heading>{t('projects.title')}</Heading>}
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
      <Button quiet label={t('auth.account.signOut')} onPress={leave} />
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

type FormProps = { form: FieldForm; storage: Storage; ready: boolean; onFill: () => void; onBack: () => void; children: ReactNode };
function FormScreen({ form, storage, ready, onFill, onBack, children }: FormProps) {
  const t = useTranslations();
  const format = useFormatter();
  const nameOf = useName();
  const [state, setState] = useState<'ready' | 'missing' | 'unreadable'>();
  useEffect(() => {
    // Looks again when an update is over: the questions may have come with it.
    void loadDefinition(storage, form.version_id).then((found) => setState(typeof found === 'object' ? 'ready' : found));
  }, [storage, form.version_id, ready]);
  return (
    <Screen list>
      <Title>{nameOf(form)}</Title>
      <Text tone="muted">
        {t('forms.publishedOn', { version: form.version, date: format.dateTime(new Date(form.published_at), { dateStyle: 'long' }) })}
      </Text>
      {state === 'missing' && <Alert>{t('mobile.questionsMissing')}</Alert>}
      {state === 'unreadable' && <Alert>{t('mobile.questionsUnreadable')}</Alert>}
      {state === 'ready' && <Button label={t('submissions.fill')} onPress={onFill} />}
      {children}
      <Button quiet label={t('mobile.cancel')} onPress={onBack} />
    </Screen>
  );
}
