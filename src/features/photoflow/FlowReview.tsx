import { useId } from 'react';
import { Check, Clock, Footprints, MapPin, MoonStar } from 'lucide-react';
import { formatMonthDayWeek } from '@/domain/date';
import type { FlowQuestion } from '@/domain/photoFlow';
import { Button, Chip, Icon, Note } from '@/ui';
import { type FlowOp, type ReviewItem, type SamePlaceItem, stopKey } from './flowEdit';
import { FlowThumb } from './FlowPreview';
import styles from './photoflow.module.css';

export interface ReviewActions {
  answer: (key: string) => void;
  onOp: (op: FlowOp) => void;
  setLateNightMode: (mode: 'previous-day' | 'same-day') => void;
  setDeviceOffset: (device: string, minutes: number) => void;
}

function minutesText(minutes: number): string {
  const abs = Math.abs(minutes);
  const text = abs >= 60 ? `${Math.floor(abs / 60)}시간${abs % 60 ? ` ${abs % 60}분` : ''}` : `${abs}분`;
  return `${minutes >= 0 ? '+' : '−'}${text}`;
}

function QuestionCard({ item, question, thumbs, firstPhotoOf, actions, hint }: { item: ReviewItem; question: FlowQuestion; thumbs: ReadonlyMap<string, string>; firstPhotoOf: (stopId: string) => string | undefined; actions: ReviewActions; hint?: string }) {
  const titleId = useId();
  const done = () => actions.answer(item.key);
  if (question.kind === 'late-night') {
    return (
      <li className={styles.question}>
        <p className={styles.questionTitle} id={titleId}>
          <Icon icon={MoonStar} size={15} /> 새벽 사진 {question.photoIds.length}장
        </p>
        <p className={styles.questionBody}>{question.message}</p>
        <ul className={styles.strip} aria-label="새벽 사진">
          {question.photoIds.slice(0, 6).map((id) => (
            <li key={id} className={styles.stripItem}>
              <FlowThumb url={thumbs.get(id)} />
            </li>
          ))}
        </ul>
        <div className={styles.answerRow} role="group" aria-label="새벽 사진을 담을 날">
          <Button size="sm" variant="primary" onClick={() => actions.setLateNightMode('previous-day')}>
            전날로
          </Button>
          <Button size="sm" onClick={() => actions.setLateNightMode('same-day')}>
            그날로
          </Button>
        </div>
        <p className={styles.small}>고른 답은 이번에 고른 새벽 사진 모두에 적용돼요.</p>
      </li>
    );
  }
  if (question.kind === 'ambiguous-place') {
    const photoId = firstPhotoOf(question.stopId);
    return (
      <li className={styles.question}>
        <p className={styles.questionTitle} id={titleId}>
          <Icon icon={MapPin} size={15} /> 어느 곳이었나요?
        </p>
        <p className={styles.questionBody}>{question.message}</p>
        {photoId ? (
          <span className={styles.questionThumb} aria-hidden="true">
            <FlowThumb url={thumbs.get(photoId)} />
          </span>
        ) : null}
        <div className={styles.answerRow} role="group" aria-label="머문 곳 고르기">
          {question.candidates.map((candidate) => (
            <Chip
              key={candidate.id}
              variant="dashed"
              onClick={() => {
                if (photoId) actions.onOp({ kind: 'place', photoId, place: candidate });
                done();
              }}
            >
              {candidate.name} · {candidate.meters}m
            </Chip>
          ))}
          <Chip
            variant="light"
            onClick={() => {
              if (photoId) actions.onOp({ kind: 'place', photoId, place: null });
              done();
            }}
          >
            {question.candidates.length >= 3 ? '모두 아니에요' : question.candidates.length === 2 ? '둘 다 아니에요' : '아니에요'}
          </Chip>
        </div>
      </li>
    );
  }
  return (
    <li className={styles.question}>
      <p className={styles.questionTitle} id={titleId}>
        <Icon icon={Clock} size={15} /> {question.device} 시계
      </p>
      <p className={styles.questionBody}>{question.message}</p>
      {hint ? <p className={styles.small}>{hint}</p> : null}
      <div className={styles.answerRow} role="group" aria-label={`${question.device} 시계 보정`}>
        <Button size="sm" variant="primary" onClick={() => actions.setDeviceOffset(question.device, question.offsetMinutes)}>
          {minutesText(question.offsetMinutes)} 맞추기
        </Button>
        <Button size="sm" onClick={done}>
          그대로 두기
        </Button>
      </div>
    </li>
  );
}

/** 애매한 것만 모아 확인: 새벽 사진·여러 후보 장소·기기 시계·같은 곳인지·확실하지 않은 장소 제안 */
export function FlowReview({ items, thumbs, firstPhotoOf, hints, actions }: { items: readonly ReviewItem[]; thumbs: ReadonlyMap<string, string>; firstPhotoOf: (stopId: string) => string | undefined; hints: ReadonlyMap<string, string>; actions: ReviewActions }) {
  if (items.length === 0) {
    return (
      <Note>
        <span className={styles.noteRow}>
          <Icon icon={Check} size={15} /> 확인할 것을 모두 마쳤어요. 저장하면 다이어리에 담겨요.
        </span>
      </Note>
    );
  }
  return (
    <ul className={styles.questions} aria-label="확인할 것">
      {items.map((item) =>
        item.kind === 'question' ? (
          <QuestionCard key={item.key} item={item} question={item.question} thumbs={thumbs} firstPhotoOf={firstPhotoOf} actions={actions} hint={item.question.kind === 'device-clock' ? hints.get(item.question.device) : undefined} />
        ) : item.kind === 'same-place' ? (
          <SamePlace key={item.key} item={item} thumbs={thumbs} actions={actions} />
        ) : (
          <PlaceConfirm key={item.key} item={item} thumbs={thumbs} actions={actions} />
        ),
      )}
    </ul>
  );
}

function PlaceConfirm({ item, thumbs, actions }: { item: Extract<ReviewItem, { kind: 'place' }>; thumbs: ReadonlyMap<string, string>; actions: ReviewActions }) {
  const titleId = useId();
  const { stop } = item;
  const key = stopKey(stop);
  const name = stop.place?.name ?? '';
  return (
    <li className={styles.question}>
      <p className={styles.questionTitle} id={titleId}>
        <Icon icon={MapPin} size={15} /> {stop.start} · &lsquo;{name}&rsquo;였나요?
      </p>
      <p className={styles.questionBody}>
        {stop.place?.hint ? `그 날 일정 순서로 짐작한 곳이에요. 이 사진 ${stop.photoIds.length}장을 여기에서 찍었는지 봐 주세요.` : null}
        {stop.place?.hint ? null : <>사진 {stop.photoIds.length}장을 {name}{(stop.place?.meters ?? 0) < 30 ? '' : `에서 ${stop.place?.meters ?? 0}m 떨어진 곳`}에서 찍었어요. {stop.reasons[0] ?? ''}</>}
      </p>
      <span className={styles.questionThumb} aria-hidden="true">
        <FlowThumb url={thumbs.get(stop.coverPhotoId)} />
      </span>
      <div className={styles.answerRow} role="group" aria-label={`${stop.start} ${name} 확인`}>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            actions.onOp({ kind: 'confirm', photoId: key });
            actions.answer(item.key);
          }}
        >
          맞아요
        </Button>
        <Button
          size="sm"
          onClick={() => {
            actions.onOp({ kind: 'place', photoId: key, place: null });
            actions.answer(item.key);
          }}
        >
          아니에요
        </Button>
      </div>
    </li>
  );
}

/** 가까운 두 머문 곳: 경계의 앞뒤 사진 한 장씩을 보여 주고 같은 곳이었는지 물어요 */
function SamePlace({ item, thumbs, actions }: { item: SamePlaceItem; thumbs: ReadonlyMap<string, string>; actions: ReviewActions }) {
  const { before, after, meters, minutes } = item;
  const names = [...new Set([before.place?.name, after.place?.name].filter((name) => !!name))].join(', ');
  return (
    <li className={styles.question}>
      <p className={styles.questionTitle}>
        <Icon icon={Footprints} size={15} /> 같은 곳이었나요?
      </p>
      <p className={styles.questionBody}>
        {formatMonthDayWeek(before.date)} {before.end} 사진과 {after.start} 사진이에요. {names ? `${names} 근처예요. ` : ''}
        {meters < 10 ? '거의 같은 자리에서' : `약 ${Math.round(meters / 10) * 10}m 떨어진 곳에서`} {minutes < 1 ? '바로 이어' : `${minutes}분 뒤에`} 찍었어요. 공원이나 시장처럼 넓은 한 곳이면 합쳐 드려요.
      </p>
      <ul className={styles.strip} aria-hidden="true">
        {[before.photoIds.at(-1), after.photoIds[0]].map((id, index) => (
          <li key={index} className={styles.questionThumb}>
            <FlowThumb url={id ? thumbs.get(id) : undefined} />
          </li>
        ))}
      </ul>
      <div className={styles.answerRow} role="group" aria-label={`${before.end}, ${after.start} 사진이 같은 곳인지`}>
        {/* 합치면 경계가 사라져 질문도 없어져요. 되돌리면 다시 물어봐요 */}
        <Button size="sm" variant="primary" onClick={() => actions.onOp({ kind: 'merge', photoId: stopKey(after) })}>
          같은 곳이에요
        </Button>
        <Button size="sm" onClick={() => actions.answer(item.key)}>
          다른 곳이에요
        </Button>
      </div>
    </li>
  );
}
