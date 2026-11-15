import { useState } from 'react';
import { Languages, Maximize2 } from 'lucide-react';
import { destinationCountryCode, languageByCode, translationTargets } from '@/domain/languages';
import type { Place, PlaceLocal, Trip } from '@/domain/types';
import { Button, Chip } from '@/ui';
import { ShowLocalDialog } from './ShowLocalDialog';
import { TranslateDialog } from './TranslateDialog';
import { LOCAL_FIELDS, LOCAL_FIELD_LABEL, LOCAL_FIELD_OBJECT, type LocalField, droppedByLangChange, localEntries, localTextOf, originalOf, sourceLabel } from './localText';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

/** 카드 머리 아래에 한 줄: "일본어: 伏見稲荷大社 · 기계 번역" */
export function LocalNameLine({ local }: { local: PlaceLocal | undefined }) {
  const name = localTextOf(local, 'name');
  if (!local || !name) return null;
  const language = languageByCode(local.lang);
  return (
    <p className={styles.localLine}>
      <span className={styles.localLang}>{language?.ko ?? local.lang}</span>
      <span className={styles.localText} lang={local.lang}>
        {name}
      </span>
      <Chip variant="dashed">{sourceLabel(local.source)}</Chip>
    </p>
  );
}

/**
 * 장소 자세히 안의 "현지어로" 묶음: 이름·주소·메모를 목적지 나라의 말(또는 영어)로 번역해 따로 저장해요.
 * 한국어 원문은 그대로예요. 눌렀을 때만 번역 창을 열고, 글을 쓰는 중에는 아무것도 하지 않아요.
 */
export function PlaceTranslations({ trip, place, actions }: { trip: Trip; place: Place; actions: PlanActions }) {
  const destination = trip.destinations.find((entry) => entry.city === place.city) ?? trip.destinations[0];
  const targets = translationTargets(destinationCountryCode(destination));
  const saved = place.local ? languageByCode(place.local.lang) : undefined;
  const options = saved && !targets.some((entry) => entry.code === saved.code) ? [...targets, saved] : targets;
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const lang = options.find((entry) => entry.code === (chosen ?? place.local?.lang)) ?? options[0];
  const [editing, setEditing] = useState<LocalField | null>(null);
  const [showing, setShowing] = useState(false);
  if (!lang) return null;
  const present = localEntries(place.local);
  const target = editing
    ? {
        field: editing,
        original: originalOf(place, editing),
        existing: place.local?.lang === lang.code ? localTextOf(place.local, editing) : '',
        dropped: droppedByLangChange(place.local, lang.code, editing),
      }
    : null;

  return (
    <fieldset className={styles.fieldset}>
      <legend>현지어·영어로 번역</legend>
      {options.length > 1 ? (
        <div className={styles.verifyRow} role="group" aria-label={`${place.name} 번역할 언어`}>
          {options.map((entry) => (
            <Chip key={entry.code} pressed={entry.code === lang.code} selected={entry.code === lang.code} onClick={() => setChosen(entry.code)}>
              {entry.ko}
            </Chip>
          ))}
        </div>
      ) : null}
      <p className={styles.fineNote}>한국어 원문은 그대로 두고 번역을 따로 저장해요. 누를 때만 번역하고, 쓰는 중에는 아무것도 보내지 않아요.</p>
      <ul className={styles.localRows} aria-label={`${place.name} 번역`}>
        {LOCAL_FIELDS.map((field) => {
          const original = originalOf(place, field);
          const text = localTextOf(place.local, field);
          const label = LOCAL_FIELD_LABEL[field];
          const fieldLang = place.local ? languageByCode(place.local.lang) : undefined;
          return (
            <li key={field} className={styles.localRow}>
              <div className={styles.localRowHead}>
                <span className={styles.localLabel}>{label}</span>
                <span className={styles.localOriginal}>{original || '비어 있어요'}</span>
                <Button size="sm" icon={Languages} disabled={original === ''} aria-label={`${place.name} ${LOCAL_FIELD_OBJECT[field]} ${lang.ko}로`} onClick={() => setEditing(field)}>
                  {lang.ko}로
                </Button>
              </div>
              {text ? (
                <div className={styles.localBlock}>
                  <p className={styles.localText} lang={place.local?.lang}>
                    <span className={styles.localLang}>{fieldLang?.ko ?? place.local?.lang}</span> {text}
                  </p>
                  <div className={styles.verifyRow}>
                    {place.local ? <Chip variant="dashed">{sourceLabel(place.local.source)}</Chip> : null}
                    <Button size="sm" variant="quiet" aria-label={`${place.name} ${label} 번역 수정`} onClick={() => setEditing(field)}>
                      수정
                    </Button>
                    <Button size="sm" variant="quiet" aria-label={`${place.name} ${label} 번역 지우기`} onClick={() => actions.clearLocalField(place.id, field)}>
                      지우기
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={styles.verifyRow}>
        <Button size="sm" icon={Maximize2} disabled={present.length === 0} aria-label={`${place.name} 현지인에게 보여 주기`} onClick={() => setShowing(true)}>
          현지인에게 보여 주기
        </Button>
        {present.length === 0 ? <span className={styles.fineNote}>번역을 저장하면 큰 글씨로 보여 줄 수 있어요.</span> : null}
      </div>
      <TranslateDialog
        placeName={place.name}
        target={target}
        lang={lang}
        onClose={() => setEditing(null)}
        onSave={(text, source) => {
          if (editing) actions.saveLocalField(place.id, editing, lang.code, text, source);
          setEditing(null);
        }}
      />
      {showing && place.local ? <ShowLocalDialog place={place} onClose={() => setShowing(false)} /> : null}
    </fieldset>
  );
}
