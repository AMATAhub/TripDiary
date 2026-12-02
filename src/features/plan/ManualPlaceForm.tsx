import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Clock3, ExternalLink, MapPin, Search, Users, UtensilsCrossed } from 'lucide-react';
import { type StayDates, defaultStayDates } from '@/domain/dayPlan';
import type { LatLng } from '@/domain/geo';
import { PLACE_CATEGORIES, type PlaceCategory, type Trip } from '@/domain/types';
import { type GeocodeResult, type PlaceInfo, getGeocoder, googleMapsPlaceUrl, googleMapsSearchUrl, hasHangul } from '@/platform/geocode';
import { type PlaceCandidate, manualCandidate } from '@/platform/places';
import { Button, Note, SelectField, TextField } from '@/ui';
import { CopyButton } from './CopyButton';
import { StayFields, stayError } from './StayFields';
import styles from './plan.module.css';

const PRICE_TEXT = ['', '저렴해요', '보통이에요', '비싼 편이에요', '아주 비싸요'];

/** 분류별 정보 칸: 볼거리(문화·자연·쇼핑·산책) = 영업시간·붐비는 시간, 맛집·카페 = 영업시간·파는 것 */
function InfoPanel({ panel, info, picked, google, mapsUrl, hasName }: { panel: 'visit' | 'food'; info: PlaceInfo | null | 'loading'; picked: boolean; google: boolean; mapsUrl: string; hasName: boolean }) {
  const ready = info && info !== 'loading' ? info : null;
  const waiting = !google ? '구글 지도 키를 넣으면 표시돼요' : !picked ? '지도에서 찾아 고르면 표시돼요' : info === 'loading' ? '불러오는 중…' : '정보가 없어요';
  const sells = ready ? [ready.typeLabel, ...(ready.serves ?? [])].filter(Boolean).join(' · ') : '';
  return (
    <div className={styles.infoSlots} aria-label="장소 정보" aria-busy={info === 'loading'}>
      <div className={styles.infoSlot}>
        <Clock3 size={14} strokeWidth={1.5} aria-hidden="true" /> <strong>영업시간</strong>
        {ready?.hours && ready.hours.length > 0 ? (
          <>
            {ready.openNow !== undefined ? <span className={ready.openNow ? styles.openNow : styles.closedNow}>{ready.openNow ? '지금 영업 중' : '지금 영업 안 함'}</span> : null}
            <ul className={styles.hoursList}>
              {ready.hours.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : (
          <span>{ready ? '구글에 영업시간 정보가 없어요' : waiting}</span>
        )}
      </div>
      {panel === 'visit' ? (
        <p className={styles.infoSlot}>
          <Users size={14} strokeWidth={1.5} aria-hidden="true" /> <strong>붐비는 시간</strong> <span>구글이 개발자에게 주지 않는 정보라 구글 지도에서 확인해 주세요</span>
        </p>
      ) : (
        <p className={styles.infoSlot}>
          <UtensilsCrossed size={14} strokeWidth={1.5} aria-hidden="true" /> <strong>파는 것</strong> <span className={sells ? styles.infoValue : undefined}>{sells || (ready ? '정보가 없어요' : waiting)}</span>
          {ready?.priceLevel ? <span className={styles.infoValue}>· 가격대: {PRICE_TEXT[ready.priceLevel]} (현지 기준)</span> : null}
        </p>
      )}
      {ready?.summary ? <p className={styles.infoSummary}>{ready.summary}</p> : null}
      {hasName ? (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={styles.inlineLink}>
          <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" /> 구글 지도에서 보기{panel === 'visit' ? ' (붐비는 시간·리뷰)' : ' (메뉴 사진·리뷰)'}
          <span className="sr-only"> (새 창)</span>
        </a>
      ) : null}
    </div>
  );
}

type Lookup ={ state: 'idle' } | { state: 'loading' } | { state: 'done'; results: GeocodeResult[]; query: string } | { state: 'error' };

/** 분류에 따라 아래에 보여 줄 칸: 숙소 = 주소, 볼거리 = 영업시간·붐비는 시간, 맛집·카페 = 영업시간·메뉴 */
type Panel = 'stay' | 'visit' | 'food' | 'none';
const panelOf = (category: PlaceCategory): Panel =>
  category === '숙소' ? 'stay' : category === '맛집' || category === '카페' ? 'food' : category === '기타' ? 'none' : 'visit';

/**
 * 지도 검색 칸: 검색창에 적은 이름(initialName)으로 열리자마자 지도에서 찾아요. 고르면 좌표·주소가 채워지고 지도에 바로 보여요.
 * 이름을 고쳐 다시 찾을 수 있고, 찾지 않아도 이름만으로 담을 수 있어요(그때는 지도에 안 보이고 이동 시간은 추정값을 써요).
 */
export function ManualPlaceForm({
  trip,
  initialName = '',
  onSubmit,
  onCancel,
  onPreview,
}: {
  trip: Trip;
  /** 검색창에 적은 이름. 있으면 열리자마자 지도에서 찾아요. */
  initialName?: string;
  /** 숙소면 체크인·체크아웃 날짜·시각도 함께 와요 (그날 고정 일정으로 넣어요) */
  onSubmit: (candidate: PlaceCandidate, stay?: StayDates) => void;
  onCancel: () => void;
  /** 고른 위치를 지도에 미리 보여 줘요 (null이면 지워요) */
  onPreview?: (candidate: PlaceCandidate | null) => void;
}) {
  const destination = trip.destinations[0];
  const city = destination?.city ?? '';
  const near: LatLng | undefined = destination?.lat !== undefined && destination.lng !== undefined ? { lat: destination.lat, lng: destination.lng } : undefined;
  const [name, setName] = useState(initialName);
  const [category, setCategory] = useState<PlaceCategory>('기타');
  const [address, setAddress] = useState('');
  // 숙소: 머무는 날짜는 다른 숙소의 마지막 체크아웃 날(없으면 첫날)부터 1박, 시각은 보통 15시 체크인 · 11시 체크아웃 (예약 확인서대로 바꿔요)
  const [stayDates, setStayDates] = useState<StayDates>(() => ({ ...defaultStayDates(trip), checkIn: '15:00', checkOut: '11:00' }));
  const [picked, setPicked] = useState<GeocodeResult | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  // 고른 장소의 영업시간·업종 등 (구글일 때만). 'loading'이면 받는 중.
  const [info, setInfo] = useState<PlaceInfo | null | 'loading'>(null);
  const pickIdRef = useRef('');
  const geocoder = getGeocoder();
  const [errors, setErrors] = useState<{ name?: string }>({});
  const controllerRef = useRef<AbortController | null>(null);
  const previewRef = useRef(onPreview);
  useEffect(() => {
    previewRef.current = onPreview;
  });
  // 닫히면 지도 미리보기와 진행 중인 검색을 지워요
  useEffect(
    () => () => {
      controllerRef.current?.abort();
      previewRef.current?.(null);
    },
    [],
  );

  const draft = (place: GeocodeResult | null, label = name): PlaceCandidate =>
    manualCandidate({ name: label.trim() || place?.name || '', city, category, lat: place?.lat, lng: place?.lng, stayMinutes: 60, address: address || place?.address });

  const search = async (text = name) => {
    const query = text.trim();
    if (!query) {
      setErrors({ name: '찾을 장소 이름을 입력해 주세요.' });
      return;
    }
    setErrors({});
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLookup({ state: 'loading' });
    try {
      const results = await getGeocoder().search(query, { near, signal: controller.signal });
      if (controller.signal.aborted) return;
      setLookup({ state: 'done', results, query });
      if (results.length === 1 && results[0]) pick(results[0], query);
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return;
      setLookup({ state: 'error' });
    }
  };

  // 검색창에서 이름을 받아 열렸으면 바로 한 번 찾아요(검색창 → 지도 검색을 한 번에).
  const searchRef = useRef(search);
  useEffect(() => {
    searchRef.current = search;
  });
  useEffect(() => {
    if (initialName.trim()) void searchRef.current(initialName);
  }, [initialName]);

  const pick = (result: GeocodeResult, label = name) => {
    setPicked(result);
    setAddress(result.address);
    onPreview?.(manualCandidate({ name: label.trim() || result.name, city, category, lat: result.lat, lng: result.lng, address: result.address }));
    pickIdRef.current = result.id;
    const source = getGeocoder();
    if (!source.details) {
      setInfo(null);
      return;
    }
    setInfo('loading');
    source.details(result).then(
      (found) => {
        if (pickIdRef.current === result.id) setInfo(found);
      },
      () => {
        if (pickIdRef.current === result.id) setInfo(null);
      },
    );
  };

  const clearPick = () => {
    setPicked(null);
    setInfo(null);
    pickIdRef.current = '';
    onPreview?.(null);
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = '장소 이름을 입력해 주세요.';
    setErrors(next);
    if (category === '숙소' && stayError(stayDates)) return;
    if (Object.keys(next).length > 0) return;
    onPreview?.(null);
    onSubmit(draft(picked), category === '숙소' && stayDates.checkIn && stayDates.checkOut ? stayDates : undefined);
  };

  const panel = panelOf(category);
  const mapsUrl = googleMapsSearchUrl(name.trim() || picked?.name || '', picked ? undefined : city);
  // 고른 곳을 구글 지도(휴대폰은 앱)로 여는 링크: 구글이 준 공식 링크가 있으면 그것, 없으면 장소 ID·좌표로 만들어요
  const pickedUrl = picked ? (info && info !== 'loading' && info.mapsUrl ? info.mapsUrl : googleMapsPlaceUrl(picked)) : '';

  return (
    <form className={styles.manualForm} onSubmit={submit} aria-label="지도 검색">
      <div className={styles.geoRow}>
        <TextField
          label="장소 이름"
          value={name}
          onChange={(value) => {
            setName(value);
            if (picked) clearPick();
          }}
          onEnter={() => void search()}
          maxLength={80}
          error={errors.name}
          placeholder="예: Henann Resort Alona Beach"
          autoFocus
          className={styles.geoName}
        />
        <Button size="sm" icon={Search} onClick={() => void search()} disabled={lookup.state === 'loading'}>
          {lookup.state === 'loading' ? '찾는 중…' : '지도에서 찾기'}
        </Button>
      </div>

      {lookup.state === 'error' ? <Note tone="error">지도 검색에 실패했어요. 잠시 뒤 다시 찾거나 이름만으로 담을 수 있어요.</Note> : null}
      {lookup.state === 'done' && lookup.results.length === 0 ? (
        <Note>
          “{lookup.query}”을(를) 지도에서 찾지 못했어요.
          {hasHangul(lookup.query) && geocoder.id === 'osm' ?' 외국 장소는 영어나 현지어 이름으로 찾으면 잘 나와요 (예: 헤난 리조트 → Henann Resort Alona Beach).' : ' 철자를 바꾸거나 도시 이름을 붙여 보세요.'}{' '}
          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={styles.inlineLink}>
            구글 지도에서 이름 확인하기
            <span className="sr-only"> (새 창)</span>
          </a>
        </Note>
      ) : null}
      {lookup.state === 'done' && lookup.results.length > 1 && !picked ? (
        <ul className={styles.geoResults} aria-label="지도 검색 결과">
          {lookup.results.map((result) => (
            <li key={result.id}>
              <button type="button" className={styles.geoResult} onClick={() => pick(result)}>
                <MapPin size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  <strong>{result.name}</strong>
                  <span className={styles.resultMeta}>{result.address}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {picked ? (
        <p className={styles.geoPicked}>
          <MapPin size={14} strokeWidth={1.5} aria-hidden="true" /> 지도에 표시했어요: <strong>{picked.name}</strong>
          <button type="button" className={styles.inlineLink} onClick={clearPick}>
            다른 곳 고르기
          </button>
        </p>
      ) : null}
      {picked ? (
        <p className={styles.geoPicked}>
          <a href={pickedUrl} target="_blank" rel="noopener noreferrer" className={styles.inlineLink}>
            <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" /> 구글 지도 앱에서 열기
            <span className="sr-only"> (새 창)</span>
          </a>
          <CopyButton text={pickedUrl} label="링크 복사" what="구글 지도 링크" />
        </p>
      ) : null}

      <div className={styles.fieldRow}>
        <SelectField label="분류" value={category} onChange={(value) => setCategory(value as PlaceCategory)} options={PLACE_CATEGORIES.map((item) => ({ value: item, label: item }))} />
      </div>

      {panel === 'stay' ? (
        <div className={styles.copyRow}>
          <TextField
            label="숙소 주소"
            value={address}
            onChange={setAddress}
            maxLength={200}
            hint={picked ? '지도에서 찾은 영어 주소예요. 고칠 수 있어요. 담으면 장소에 저장돼요.' : '지도에서 찾으면 영어 주소가 자동으로 채워져요. 직접 적어도 돼요.'}
            className={styles.geoName}
          />
          <CopyButton text={address} what="숙소 주소" className={styles.copyInline} />
        </div>
      ) : null}
      {panel === 'stay' ? (
        <StayFields trip={trip} value={stayDates} onChange={setStayDates} />

      ) : null}
      {panel === 'visit' || panel === 'food' ? <InfoPanel panel={panel} info={info} picked={!!picked} google={geocoder.id === 'google'} mapsUrl={info && info !== 'loading' && info.mapsUrl ? info.mapsUrl : mapsUrl} hasName={!!name.trim()} /> : null}

      {!picked ? <p className={styles.fineNote}>지도에서 찾지 않고 담으면 지도에 안 보이고 이동 시간은 20분(추정)으로 잡아요.</p> : null}
      <p className={styles.fineNote}>{geocoder.id === 'google' ? '지도 검색·장소 정보: Google' : '지도 검색: © OpenStreetMap 기여자 (Nominatim) · 구글 지도 키를 넣으면 한글 검색과 영업시간이 나와요'}</p>
      <div className={styles.formActions}>
        <Button variant="quiet" size="sm" onClick={onCancel}>
          닫기
        </Button>
        <Button variant="primary" size="sm" type="submit">
          일정 추가
        </Button>
      </div>
    </form>
  );
}
