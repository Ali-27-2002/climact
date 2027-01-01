import { type Answer, type AnswerProblem, type Answers, type Definition, isPlace, labelIn, longestAnswer, mostPhotos, type Place, visibleQuestions } from '@climact/forms';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as Location from 'expo-location';
import { useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { useFormatter, useLocale, useTranslations } from 'use-intl';
import type { PhotoSource, PhotoTrouble } from './photos';
import type { Photo } from './storage';
import { Alert, Button, Choice, Field, figures, Group, Strong, Text } from './ui';

const styles = StyleSheet.create({
  pictures: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  picture: { width: 140, gap: 6 },
  image: { width: 140, height: 140, borderRadius: 8 },
});
const patience = 90_000; // milliseconds; without signal, a phone needs longer to find its place

type PlaceProblem = 'refused' | 'off' | 'failed';
async function locate(): Promise<Place | PlaceProblem> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'refused';
    if (!(await Location.hasServicesEnabledAsync())) return 'off';
    const found = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
      new Promise<null>((resolve) => (timer = setTimeout(resolve, patience, null))),
    ]);
    if (!found) return 'failed';
    const { latitude, longitude, accuracy } = found.coords;
    return {
      latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6),
      accuracy: accuracy === null ? '' : String(Math.ceil(accuracy)),
      source: 'device',
    };
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

function PlaceField({ answer, onAnswer }: { answer?: Place; onAnswer: (place: Place) => void }) {
  const t = useTranslations();
  const [state, setState] = useState<'idle' | 'searching' | PlaceProblem>('idle');
  const place: Place = answer ?? { latitude: '', longitude: '', accuracy: '', source: 'typed' };
  async function search() {
    setState('searching');
    const found = await locate();
    if (typeof found === 'object') onAnswer(found);
    setState(typeof found === 'object' ? 'idle' : found);
  }
  return (
    <>
      <Button quiet busy={state === 'searching'} label={t(state === 'searching' ? 'forms.place.searching' : 'forms.place.locate')} onPress={() => void search()} />
      {state !== 'idle' && state !== 'searching' && <Alert>{t(`mobile.place.${state}`)}</Alert>}
      {place.source === 'device' && !!place.accuracy && <Text>{t('forms.place.measured', { metres: place.accuracy })}</Text>}
      {(['latitude', 'longitude'] as const).map((side) => (
        <Field
          key={side}
          label={t(`forms.place.${side}`)}
          value={place[side]}
          keyboardType={figures}
          maxLength={40}
          // A changed figure is no longer what the phone measured.
          onChangeText={(text) => onAnswer({ ...place, [side]: text, accuracy: '', source: 'typed' })}
        />
      ))}
    </>
  );
}

const two = (figure: number) => String(figure).padStart(2, '0');
/** The day on the calendar of this phone. toISOString would give the day in Greenwich. */
const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const noonOf = (day: string) => new Date(`${day}T12:00:00`);

function DateField({ name, answer, onAnswer }: { name: string; answer: string; onAnswer: (day: string) => void }) {
  const t = useTranslations('mobile');
  const format = useFormatter();
  const value = answer ? noonOf(answer) : new Date();
  const take = (_: unknown, date: Date) => onAnswer(dayOf(date));
  return (
    <>
      {!!answer && <Text>{format.dateTime(new Date(`${answer}T00:00:00Z`), { dateStyle: 'full', timeZone: 'UTC' })}</Text>}
      {Platform.OS === 'android' ? (
        <Button quiet label={t('chooseDate')} hint={name} onPress={() => DateTimePickerAndroid.open({ value, mode: 'date', onValueChange: take })} />
      ) : (
        <DateTimePicker value={value} mode="date" onValueChange={take} />
      )}
      {!!answer && <Button quiet label={t('clearDate')} hint={name} onPress={() => onAnswer('')} />}
    </>
  );
}

type PhotosProps = { name: string; photos: Photo[]; onAdd: (source: PhotoSource, free: number) => Promise<PhotoTrouble | undefined>; onRemove: (id: string) => void };
function PhotosField({ name, photos, onAdd, onRemove }: PhotosProps) {
  const t = useTranslations();
  const [state, setState] = useState<'idle' | 'reading' | PhotoTrouble>('idle');
  const free = mostPhotos - photos.length;
  async function add(source: PhotoSource) {
    setState('reading');
    setState((await onAdd(source, free)) ?? 'idle');
  }
  return (
    <>
      {photos.length > 0 && (
        <View style={styles.pictures}>
          {photos.map(({ id, preview }, index) => (
            <View key={id} style={styles.picture}>
              {preview ? (
                <Image source={{ uri: preview }} accessibilityLabel={t('forms.photos.alt', { number: index + 1, question: name })} style={styles.image} />
              ) : (
                <Text tone="muted">{t('mobile.photos.sent')}</Text>
              )}
              <Button quiet label={t('mobile.photos.removeOne', { number: index + 1 })} hint={name} onPress={() => onRemove(id)} />
            </View>
          ))}
        </View>
      )}
      {free > 0 &&
        (['camera', 'library'] as const).map((source) => (
          <Button key={source} quiet busy={state === 'reading'} label={t(`mobile.photos.${source}`)} hint={name} onPress={() => void add(source)} />
        ))}
      {state === 'reading' && <Text>{t('forms.photos.reading')}</Text>}
      {state === 'tooMany' && <Alert>{t('forms.photos.tooMany', { most: mostPhotos })}</Alert>}
      {state !== 'idle' && state !== 'reading' && state !== 'tooMany' && <Alert>{t(`mobile.photos.${state}`)}</Alert>}
      <Text tone="muted">{t('mobile.photos.help', { most: mostPhotos })}</Text>
    </>
  );
}

type Props = {
  definition: Definition;
  answers: Answers;
  photos: Photo[];
  problems: Record<string, AnswerProblem>;
  onAnswer: (question: string, answer: Answer) => void;
  onAddPhotos: (question: string, source: PhotoSource, free: number) => Promise<PhotoTrouble | undefined>;
  onRemovePhoto: (id: string) => void;
};

/** The questions that apply, as the person in the field sees them. The website has the same in form-fields.tsx. */
export function Fields({ definition, answers, photos, problems, onAnswer, onAddPhotos, onRemovePhoto }: Props) {
  const t = useTranslations('forms');
  const locale = useLocale();
  return visibleQuestions(definition, answers).map((q) => {
    const answer = answers[q.key];
    const chosen = isPlace(answer) ? [] : [answer ?? []].flat();
    const name = labelIn(q.label, locale) || t('unnamed');
    const title = q.required ? name : `${name} (${t('optional')})`;
    const problem = problems[q.key];
    const plain = q.type === 'text' || q.type === 'number';
    return (
      <Group key={q.key}>
        {!plain && <Strong>{title}</Strong>}
        {plain && (
          <Field
            label={title}
            value={chosen[0] ?? ''}
            keyboardType={q.type === 'number' ? figures : undefined}
            maxLength={longestAnswer}
            onChangeText={(text) => onAnswer(q.key, text)}
          />
        )}
        {q.options.map(({ key, label }) => {
          const many = q.type === 'multiple';
          const on = chosen.includes(key);
          return (
            <Choice
              key={key}
              many={many}
              chosen={on}
              label={labelIn(label, locale) || t('unnamedOption')}
              onPress={() => onAnswer(q.key, !many ? key : on ? chosen.filter((other) => other !== key) : [...chosen, key])}
            />
          );
        })}
        {q.type === 'date' && <DateField name={name} answer={chosen[0] ?? ''} onAnswer={(day) => onAnswer(q.key, day)} />}
        {q.type === 'location' && <PlaceField answer={isPlace(answer) ? answer : undefined} onAnswer={(place) => onAnswer(q.key, place)} />}
        {q.type === 'photo' && (
          <PhotosField
            name={name}
            photos={photos.filter(({ question }) => question === q.key)}
            onAdd={(source, free) => onAddPhotos(q.key, source, free)}
            onRemove={onRemovePhoto}
          />
        )}
        {problem && (
          <Alert>
            {t(`answer.${problem}`)}
            {problem === 'limits' && !!q.min && ` ${t('answer.min', { limit: q.min })}`}
            {problem === 'limits' && !!q.max && ` ${t('answer.max', { limit: q.max })}`}
          </Alert>
        )}
      </Group>
    );
  });
}
