import type { FieldProject } from '@climact/core';
import { type Answer, answerProblems, type Answers, answersSchema, cleanAnswers, type Definition, definitionSchema } from '@climact/forms';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import type { DraftKeeper } from './draft';
import { Fields } from './fields';
import { useName } from './names';
import { type PhotoSource, takePhotos } from './photos';
import { StartingScreen } from './screens';
import type { Photo, Storage } from './storage';
import { Alert, Button, Choice, Group, Row, Screen, Strong, Text, Title } from './ui';

/** The questions, or why this phone cannot show them. */
export async function loadDefinition(storage: Storage, version: string): Promise<Definition | 'missing' | 'unreadable'> {
  try {
    const text = await storage.definition(version);
    return text ? (definitionSchema.safeParse(JSON.parse(text)).data ?? 'unreadable') : 'missing';
  } catch {
    return 'unreadable';
  }
}

function SiteField({ sites, site, onSite }: { sites: FieldProject['sites']; site: string | null; onSite: (site: string | null) => void }) {
  const t = useTranslations('submissions');
  const nameOf = useName();
  const [open, setOpen] = useState(false);
  const chosen = sites.find(({ id }) => id === site);
  const choose = (id: string | null) => {
    setOpen(false);
    onSite(id);
  };
  return (
    <Group>
      <Strong>{`${t('site')} (${t('optional')})`}</Strong>
      {open ? (
        <>
          <Choice label={t('noSite')} chosen={!site} onPress={() => choose(null)} />
          {sites.map((one) => (
            <Choice key={one.id} label={`${nameOf(one)} · ${one.code}`} chosen={one.id === site} onPress={() => choose(one.id)} />
          ))}
        </>
      ) : (
        <Row title={chosen ? nameOf(chosen) : t('noSite')} text={chosen?.code} onPress={() => setOpen(true)} />
      )}
      {!!site && !chosen && <Alert>{t('problems.site')}</Alert>}
    </Group>
  );
}

type Props = {
  storage: Storage;
  draft: DraftKeeper;
  /** Missing if the project is no longer listed. What was written can still be finished. */
  project: FieldProject | undefined;
  onDone: () => void;
  onBack: () => void;
};

export function FillScreen(props: Props) {
  const { storage, draft, onBack } = props;
  const t = useTranslations();
  const [found, setFound] = useState<{ definition: Definition | 'missing' | 'unreadable'; photos: Photo[] }>();
  useEffect(() => {
    void Promise.all([loadDefinition(storage, draft.first.version), storage.photos(draft.first.id)]).then(
      ([definition, photos]) => setFound({ definition, photos }),
      () => setFound({ definition: 'unreadable', photos: [] }),
    );
  }, [storage, draft]);
  if (!found) return <StartingScreen />;
  if (typeof found.definition === 'object') return <Questions {...props} definition={found.definition} stored={found.photos} />;
  return (
    <Screen list>
      <Alert>{t(found.definition === 'missing' ? 'mobile.questionsMissing' : 'mobile.questionsUnreadable')}</Alert>
      <Button quiet label={t('mobile.cancel')} onPress={onBack} />
    </Screen>
  );
}

function Questions({ storage, draft, project, definition, stored, onDone, onBack }: Props & { definition: Definition; stored: Photo[] }) {
  const t = useTranslations();
  const nameOf = useName();
  const { first } = draft;
  const [typed, setTyped] = useState<Answers>(() => answersSchema.parse(JSON.parse(first.answers)));
  const now = useRef(typed); // a location can arrive long after the button was pressed, when other answers have changed
  const [site, setSite] = useState(first.site);
  const [photos, setPhotos] = useState(stored);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<'notStored' | 'notFinished'>();

  // Photos on this phone, and in a correction also those that were sent before: of these only the names are here.
  const here = new Set(photos.map(({ id }) => id));
  const sent = !first.corrects ? [] : definition.questions.flatMap(({ key, type }) =>
    type !== 'photo' ? [] : ((typed[key] as string[] | undefined) ?? []).filter((id) => !here.has(id)).map((id): Photo => ({ id, question: key, preview: '' })));
  const shown = [...sent, ...photos];
  const answers: Answers = { ...typed };
  for (const { key, type } of definition.questions)
    if (type === 'photo') answers[key] = shown.filter(({ question }) => question === key).map(({ id }) => id);
  const problems = tried ? answerProblems(definition, answers) : {};
  const wrong = Object.keys(problems).length;

  const save = useCallback(
    async (change: Parameters<DraftKeeper['save']>[0]) => {
      try {
        await draft.save(change);
        setTrouble(undefined);
        return true;
      } catch {
        setTrouble('notStored');
        return false;
      }
    },
    [draft],
  );
  function answer(question: string, value: Answer) {
    now.current = { ...now.current, [question]: value };
    setTyped(now.current);
    void save({ answers: JSON.stringify(now.current) });
  }
  async function addPhotos(question: string, source: PhotoSource, free: number) {
    setBusy(true);
    try {
      if (!(await save({}))) return 'notStored' as const; // photos belong to a draft, so it has to exist
      const failed = await takePhotos(storage, first.id, question, source, free);
      setPhotos(await storage.photos(first.id));
      return failed;
    } catch {
      return 'notStored' as const;
    } finally {
      setBusy(false);
    }
  }
  async function removePhoto(id: string) {
    for (const { key, type } of definition.questions) {
      const named = now.current[key];
      if (type === 'photo' && Array.isArray(named) && named.includes(id)) answer(key, named.filter((other) => other !== id));
    }
    try {
      await storage.removePhoto(id);
      setPhotos((all) => all.filter((photo) => photo.id !== id));
    } catch {
      setTrouble('notStored');
    }
  }
  async function finish() {
    setTried(true);
    if (Object.keys(answerProblems(definition, answers)).length) return;
    setBusy(true);
    if (await save({})) {
      const clean = cleanAnswers(definition, answers);
      const kept = definition.questions.flatMap(({ key, type }) => (type === 'photo' ? ((clean[key] as string[] | undefined) ?? []) : []));
      try {
        await storage.finish(first.id, JSON.stringify(clean), kept);
        return onDone();
      } catch {
        setTrouble('notFinished');
      }
    }
    setBusy(false);
  }

  return (
    <Screen list>
      <Title>{nameOf(JSON.parse(first.title))}</Title>
      <Text tone="muted">{t('mobile.finishText')}</Text>
      {!!project && (project.sites.length > 0 || !!site) && (
        <SiteField
          sites={project.sites}
          site={site}
          onSite={(id) => {
            setSite(id);
            void save({ site: id });
          }}
        />
      )}
      <Fields
        definition={definition}
        answers={answers}
        photos={shown}
        problems={problems}
        onAnswer={answer}
        onAddPhotos={addPhotos}
        onRemovePhoto={(id) => void removePhoto(id)}
      />
      {wrong > 0 && <Alert>{t('submissions.wrong', { count: wrong })}</Alert>}
      {trouble && <Alert>{t(`mobile.${trouble}`)}</Alert>}
      <Button label={t('mobile.finish')} busy={busy} onPress={() => void finish()} />
      <Button quiet label={t('mobile.cancel')} busy={busy} onPress={onBack} />
    </Screen>
  );
}
