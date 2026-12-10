import { useState } from 'react';
import { BedDouble, ChevronDown, Pencil, Plane, Plus } from 'lucide-react';
import { formatMonthDay } from '@/domain/date';
import { type StayDates, defaultStayDates, isFlightPlace, stayDatesOf } from '@/domain/dayPlan';
import type { Trip } from '@/domain/types';
import { Button, Card, CardHead, TextField, cx } from '@/ui';
import { CopyButton } from './CopyButton';
import { RoundTripDialog } from './RoundTripDialog';
import { StayFields, stayError } from './StayFields';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

/**
 * 여행 뼈대: 항공편과 숙소 체크인·체크아웃. 날짜별 계획 맨 위에 있고, 둘 다 "고정 일정"이라 추천 일정이 옮기지 않아요.
 * 빈 시간 추천은 이 뼈대를 피해서 나와요(도착 1시간 뒤부터, 출발 2시간 30분 전까지).
 */
export function TripFrame({ trip, actions, onFindStay }: { trip: Trip; actions: PlanActions; onFindStay: () => void }) {
  const [flightOpen, setFlightOpen] = useState(false);
  const flights = trip.places.filter((place) => isFlightPlace(place));
  const stays = trip.places.filter((place) => place.category === '숙소');
  const itemsOf = (placeId: string) => trip.schedule.filter((item) => item.placeId === placeId).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  return (
    <Card className={styles.frame} labelledBy="trip-frame">
      <CardHead id="trip-frame" icon={Plane} title="여행 뼈대" level={3} right={<Button size="sm" icon={flights.length ? Pencil : Plus} onClick={() => setFlightOpen(true)}>왕복 항공편</Button>} />
      <ul className={styles.frameList}>
        {flights.map((place) => (
          <li key={place.id} className={styles.frameRow}>
            <Plane size={16} strokeWidth={1.7} aria-hidden="true" />
            <span className={styles.frameName}>{place.name}</span>
            <span className={styles.frameMeta}>{itemsOf(place.id).map((item) => `${formatMonthDay(item.date)} ${item.start}–${item.end}`).join(' · ')}</span>
          </li>
        ))}
        {stays.map((place) => (
          <StayRow key={`${place.id}-${JSON.stringify(stayDatesOf(trip, place.id))}-${place.address ?? ''}`} trip={trip} placeId={place.id} name={place.name} address={place.address} items={itemsOf(place.id)} actions={actions} />
        ))}
        {flights.length === 0 ? <li className={styles.frameHint}>항공편을 넣으면 첫날은 도착 뒤, 마지막 날은 출발 전까지만 일정을 추천해요.</li> : null}
        {stays.length === 0 ? (
          <li className={styles.frameHint}>
            숙소 이름을 검색창에 적고 지도에서 찾으면 주소와 체크인·체크아웃이 일정에 들어가요.{' '}
            <button type="button" className={styles.inlineLink} onClick={onFindStay}>
              숙소 찾기
            </button>
          </li>
        ) : null}
      </ul>
      {flightOpen ? <RoundTripDialog trip={trip} onClose={() => setFlightOpen(false)} onSave={(legs) => actions.saveFlights(legs)} /> : null}
    </Card>
  );
}

function StayRow({ trip, placeId, name, address, items, actions }: { trip: Trip; placeId: string; name: string; address?: string; items: Trip['schedule']; actions: PlanActions }) {
  // 숙소마다 머무는 날짜가 달라요: 체크인 날·시각, 체크아웃 날·시각을 따로 정해요 (여행 전체가 아니어도 돼요)
  const saved = stayDatesOf(trip, placeId);
  const [stay, setStay] = useState<StayDates>(() => saved ?? { ...defaultStayDates(trip, placeId), checkIn: '15:00', checkOut: '11:00' });
  const [addressDraft, setAddressDraft] = useState(address ?? '');
  // 접었다 펴요: 날짜를 아직 안 정했으면 펴 두고, 정했으면 접어 둬요 (접어도 주소는 보이고 바로 복사할 수 있어요)
  const [open, setOpen] = useState(!saved);
  const error = stayError(stay);
  const bodyId = `stay-body-${placeId}`;
  const save = () => {
    const nextAddress = addressDraft.trim();
    if (nextAddress !== (address ?? '')) actions.updatePlace(placeId, { address: nextAddress || undefined });
    actions.addStay(placeId, stay);
    setOpen(false);
  };
  return (
    <li className={styles.frameStay}>
      <button type="button" className={styles.frameStayToggle} aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => {
          // 펼 때는 지금 저장된 날짜·시각으로 다시 채워요 (다른 곳에서 바꿨을 수 있어요)
          if (!open && saved) setStay(saved);
          setOpen((value) => !value);
        }}>
        <BedDouble size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className={styles.frameName}>{name}</span>
        <span className={styles.frameMeta}>
          {saved && items.length > 0 ? `체크인 ${formatMonthDay(saved.inDate)} ${saved.checkIn}${items.length > 1 ? ` · 체크아웃 ${formatMonthDay(saved.outDate)} ${saved.checkOut}` : ''}` : '체크인·체크아웃 미정'}
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cx(styles.commonChevron, open && styles.commonChevronOpen)} />
      </button>
      {!open && address ? (
        <div className={styles.frameAddressRow}>
          <p className={styles.frameAddress}>{address}</p>
          <CopyButton text={address} what="숙소 주소" className={styles.copyInline} />
        </div>
      ) : null}
      {open ? (
        <div id={bodyId} className={styles.frameStayBody}>
          <div className={styles.copyRow}>
            <TextField label="숙소 주소" value={addressDraft} onChange={setAddressDraft} maxLength={200} placeholder="예: Alona Beach Rd, Panglao, Bohol" hint="택시·그랩 기사님께 보여 주기 좋아요. 영어 주소를 적어 두면 편해요." className={styles.geoName} />
            <CopyButton text={addressDraft} what="숙소 주소" className={styles.copyInline} />
          </div>
          <StayFields trip={trip} value={stay} onChange={setStay} placeId={placeId} />
          <div className={styles.frameStayActions}>
            <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>
              접기
            </Button>
            <Button size="sm" variant="primary" onClick={save} disabled={!!error}>
              {saved ? '저장' : '일정에 넣기'}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}