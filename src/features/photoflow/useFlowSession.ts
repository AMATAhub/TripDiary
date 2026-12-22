/**
 * 사진 흐름 한 번(고르기 → 분석 → 미리보기 → 확인)의 상태.
 * 분석은 기존 가져오기와 같은 어댑터(photoPlatform.analyse)를 한 장씩, 사이사이 화면에 양보하며 돌려요.
 * 저장 전에는 아무것도 저장하지 않아요.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalDate } from '@/domain/date';
import type { TripFlow } from '@/domain/photoFlow';
import type { LatLng } from '@/domain/geo';
import type { PhotoLook, Tightness } from '@/domain/photoLook';
import type { ScheduledPlace, SequencedPhoto } from '@/domain/photoSequence';
import type { MatchThresholds } from '@/domain/photoMatch';
import { needsPinTime } from '@/domain/photoRoutePin';
import { type PhotoMeta, type Trip, newId } from '@/domain/types';
import { photoLook } from '@/platform/photoLook';
import { type AnalysedPhoto, type PhotoFailure, photoPlatform, yieldToUi } from '@/platform/photos';
import { flowInput, runPhotoFlow } from './engine';
import { type EditedFlow, type FlowOp, applyOps } from './flowEdit';
import { type FlowSequence, borrowNameTimes, earlierGroups, lookTargets, sequenceFlow } from './sequenceFlow';

export interface FlowItem {
  /** 저장할 사진 id로 그대로 써요 (엔진의 머문 곳 id도 여기서 나와서 가져오기마다 겹치지 않아요) */
  id: string;
  fileName: string;
  state: 'waiting' | 'working' | 'done' | 'failed';
  photo?: AnalysedPhoto;
  failure?: PhotoFailure;
  /** 이미 가져온 사진이면 그 여행 이름 */
  duplicateOf?: string;
  /** 다른 여행에 이미 가져온 사진이면 true (이 여행에 한 번 더 담을 수 있어요). 같은 여행·이번에 두 번 고른 사진은 false */
  copyable?: boolean;
}

export type FlowPhase = 'pick' | 'analysing' | 'preview' | 'review' | 'saving';

export interface FlowSession {
  phase: FlowPhase;
  setPhase: (phase: FlowPhase) => void;
  items: FlowItem[];
  overflow: number;
  /** 분석 시작 */
  start: (files: File[]) => void;
  /** 분석을 여기까지만 하고 미리보기로 */
  stopAnalysis: () => void;
  analysed: number;
  /** 흐름에 들어간 사진 (중복·실패 제외) */
  usable: FlowItem[];
  flow: TripFlow | null;
  edited: EditedFlow | null;
  ops: FlowOp[];
  addOp: (op: FlowOp) => void;
  undoOp: () => void;
  lateNightMode?: 'previous-day' | 'same-day';
  setLateNightMode: (mode: 'previous-day' | 'same-day') => void;
  deviceOffsets: Record<string, number>;
  setDeviceOffset: (device: string, minutes: number) => void;
  answered: Set<string>;
  answer: (key: string) => void;
  visits: Record<string, boolean>;
  setVisit: (key: string, value: boolean) => void;
  /** 미리보기용 작은 사진 주소 (id → blob URL) */
  thumbs: ReadonlyMap<string, string>;
  /** 시각이나 위치를 추정해 놓은 사진 (저장할 때 추정 위치로 남겨요) */
  sequenced: ReadonlyMap<string, SequencedPhoto>;
  /** 순서 그리기 결과 (아직이면 null) */
  sequence: FlowSequence | null;
  /** 비슷한 사진인지 살펴보는 중이면 몇 장째인지 */
  comparing: { done: number; total: number } | null;
  /** 파일 이름에서 시각을 읽은 사진 수 */
  namedCount: number;
  /** 촬영 시각도 파일 이름 날짜도 없는 사진 수 */
  undatedCount: number;
  /** 사진이 제안한 여행 (순서로 정한 날짜는 쓰지 않아요) */
  suggestedTrip: TripFlow['suggestedTrip'];
  /** 묶는 정도 (auto = 하루 사진 수에 맞춰요) */
  tightness: Tightness | 'auto';
  setTightness: (value: Tightness | 'auto') => void;
  /** 올린 순서 뒤집기 */
  flip: boolean;
  setFlip: (value: boolean) => void;
  /** 이 여행에 먼저 올려 순서로 그린 사진 수와, 그 다음으로 이어 그리는지 (끄면 첫날부터 따로 그려요) */
  earlierCount: number;
  withEarlier: boolean;
  setWithEarlier: (value: boolean) => void;
  /** 순서 그리기 전, 촬영 시각을 아는 사진이 있는지 (없으면 여행 기간을 사진으로 알 수 없어요) */
  anyRealTime: boolean;
  /** 다른 여행에 이미 가져온 사진 수와, 이번에 함께 담는지 */
  copyableCount: number;
  includeCopies: boolean;
  setIncludeCopies: (value: boolean) => void;
}

/** 시각 없는 사진을 놓을 날들, 위치를 모를 때 자리 잡을 곳, 그 날 일정 */
export interface SequenceTarget {
  /** 비면 시각 없는 사진은 담지 않아요 */
  days: readonly LocalDate[];
  point?: LatLng;
  schedule?: (date: LocalDate) => readonly ScheduledPlace[];
  /** 하루만 골랐으면 그 날 (먼저 올린 사진도 그 날 것만 함께 봐요) */
  onlyDate?: LocalDate;
}

const NO_TARGET: SequenceTarget = { days: [] };

export function useFlowSession({ trip, trips, allPhotos, thresholds, sequenceFor, loadThumb }: { trip: Trip | null; trips: readonly Trip[]; allPhotos: readonly PhotoMeta[]; thresholds: MatchThresholds; /** 시각 없는 사진을 놓을 곳 (순서 그리기를 끄면 null) — 사진이 제안한 여행(순서 그리기 전)을 받아요 */ sequenceFor?: (base: TripFlow) => SequenceTarget | null; /** 저장해 둔 사진의 작은 사진 (먼저 올린 사진과 이어지는지 볼 때만) */ loadThumb?: (id: string) => Promise<Blob | undefined> }): FlowSession {
  const [phase, setPhase] = useState<FlowPhase>('pick');
  const [files, setFiles] = useState<File[] | null>(null);
  const [items, setItems] = useState<FlowItem[]>([]);
  const [ops, setOps] = useState<FlowOp[]>([]);
  const [lateNightMode, setLateNightMode] = useState<'previous-day' | 'same-day'>();
  const [deviceOffsets, setDeviceOffsets] = useState<Record<string, number>>({});
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [visits, setVisits] = useState<Record<string, boolean>>({});
  /** 다른 여행에 이미 가져온 사진도 담을지 (undefined = 저절로) */
  const [includeDuplicates, setIncludeDuplicates] = useState<boolean>();
  const tripRef = useRef(trip);
  tripRef.current = trip;
  /** 비교할 사진의 모습과 살펴본 사진 */
  const [looks, setLooks] = useState<ReadonlyMap<string, PhotoLook>>(() => new Map());
  const [compared, setCompared] = useState<ReadonlySet<string>>(() => new Set());
  const [tightness, setTightness] = useState<Tightness | 'auto'>('auto');
  const [flip, setFlip] = useState(false);
  const [withEarlier, setWithEarlier] = useState(true);
  const stopRef = useRef(false);
  // 분석을 시작할 때의 사진 목록으로 중복을 봐요 (저장하는 동안 목록이 늘어도 다시 분석하지 않아요)
  const knownRef = useRef({ trips, allPhotos });

  const accepted = useMemo(() => (files ? files.slice(0, photoPlatform.maxBatch) : []), [files]);
  const overflow = files ? files.length - accepted.length : 0;

  const start = useCallback((picked: File[]) => {
    if (picked.length === 0) return;
    knownRef.current = { trips, allPhotos };
    stopRef.current = false;
    setOps([]);
    setAnswered(new Set());
    setVisits({});
    setLateNightMode(undefined);
    setDeviceOffsets({});
    setLooks(new Map());
    setIncludeDuplicates(undefined);
    setCompared(new Set());
    setTightness('auto');
    setFlip(false);
    setWithEarlier(true);
    setFiles(picked);
    setPhase('analysing');
  }, [trips, allPhotos]);

  useEffect(() => {
    if (accepted.length === 0) return;
    let cancelled = false;
    const ids = accepted.map(() => newId('ph'));
    setItems(accepted.map((file, index) => ({ id: ids[index] as string, fileName: file.name || `사진 ${index + 1}`, state: 'waiting' })));
    const tripNames = new Map(knownRef.current.trips.map((item) => [item.id, item.name]));
    const known = new Map(knownRef.current.allPhotos.filter((photo) => photo.hash).map((photo) => [photo.hash, { name: tripNames.get(photo.tripId) ?? '다른 여행', tripId: photo.tripId }]));
    const currentTripId = tripRef.current?.id;
    const seen = new Set<string>();
    void (async () => {
      for (let index = 0; index < accepted.length; index += 1) {
        if (cancelled || stopRef.current) break;
        const id = ids[index] as string;
        setItems((list) => list.map((item) => (item.id === id ? { ...item, state: 'working' } : item)));
        const result = await photoPlatform.analyse(accepted[index] as File);
        if (cancelled) return;
        let duplicateOf: string | undefined;
        let copyable = false;
        if (result.ok) {
          const earlier = known.get(result.photo.hash);
          if (seen.has(result.photo.hash)) duplicateOf = '이번에 고른 사진';
          else if (earlier) {
            duplicateOf = earlier.name;
            copyable = earlier.tripId !== currentTripId;
          }
          seen.add(result.photo.hash);
        }
        setItems((list) => list.map((item) => (item.id !== id ? item : result.ok ? { ...item, state: 'done', photo: result.photo, duplicateOf, ...(copyable ? { copyable } : {}) } : { ...item, state: 'failed', failure: result.failure })));
        await yieldToUi();
      }
      if (cancelled) return;
      setItems((list) => list.filter((item) => item.state === 'done' || item.state === 'failed'));
      setPhase('preview');
    })();
    return () => {
      cancelled = true;
    };
  }, [accepted]);

  const stopAnalysis = useCallback(() => {
    stopRef.current = true;
  }, []);

  // 다른 여행에 이미 가져온 사진: 고른 사진이 모두 그런 사진이면 저절로 담고(새 여행으로 다시 정리할 때 등), 아니면 사용자가 고르게 해요
  const fresh = items.filter((item) => item.state === 'done' && item.photo && !item.duplicateOf).length;
  const copyableCount = items.filter((item) => item.state === 'done' && item.photo && item.copyable).length;
  const includeCopies = includeDuplicates ?? (fresh === 0 && copyableCount > 0);
  const usable = useMemo(() => items.filter((item) => item.state === 'done' && item.photo && (!item.duplicateOf || (includeCopies && item.copyable))), [items, includeCopies]);
  const ready = phase !== 'pick' && phase !== 'analysing';
  const fileNames = useMemo(() => new Map(usable.map((item) => [item.id, item.fileName])), [usable]);
  // 촬영 시각이 없으면 카메라가 붙인 파일 이름의 날짜를 먼저 써요
  const prepared = useMemo(() => borrowNameTimes(ready ? usable.map((item) => flowInput(item.id, (item.photo as AnalysedPhoto).facts)) : [], fileNames, trip), [ready, usable, fileNames, trip]);
  const { inputs, named } = prepared;
  const options = useMemo(() => ({ thresholds, deviceOffsets, ...(lateNightMode ? { lateNightMode } : {}) }), [thresholds, deviceOffsets, lateNightMode]);
  const baseFlow = useMemo(() => (ready ? runPhotoFlow(inputs, trip, options) : null), [ready, inputs, trip, options]);
  const undatedCount = baseFlow?.noTimePhotoIds.length ?? 0;

  // 시각 없는 사진을 놓을 곳 (담지 않기로 했으면 위치만 모르는 사진만 봐요)
  const target = useMemo(() => (baseFlow && sequenceFor ? sequenceFor(baseFlow) : null) ?? NO_TARGET, [baseFlow, sequenceFor]);
  // 이 여행에 먼저 올려 순서로 그린 묶음 (분석을 시작할 때의 목록 — 저장하는 동안 바뀌지 않아요)
  const tripId = trip?.id;
  const placing = undatedCount > 0 && target.days.length > 0;
  const savedPhotos = useMemo(() => (ready && tripId ? knownRef.current.allPhotos.filter((photo) => photo.tripId === tripId) : []), [ready, tripId]);
  const earlier = useMemo(() => (placing ? earlierGroups(savedPhotos, looks, target.onlyDate) : []), [placing, savedPhotos, looks, target.onlyDate]);
  const earlierCount = useMemo(() => {
    const ids = new Set(earlier.flatMap((group) => group.ids));
    return savedPhotos.filter((photo) => ids.has(photo.id) && needsPinTime(photo)).length;
  }, [earlier, savedPhotos]);
  const joinIds = useMemo(() => (withEarlier ? (earlier.at(-1)?.ids.slice(-6) ?? []) : []), [withEarlier, earlier]);
  const joinKey = joinIds.join('|');

  // 비교가 필요한 사진: 작은 사진으로 모습을 한 장씩 읽어요 (기기 안에서만)
  const lookIds = useMemo(() => (baseFlow ? [...lookTargets(inputs, baseFlow), ...(joinKey ? joinKey.split('|') : [])] : []), [inputs, baseFlow, joinKey]);
  const loadThumbRef = useRef(loadThumb);
  loadThumbRef.current = loadThumb;
  const previews = useMemo(() => new Map(usable.map((item) => [item.id, item.photo?.preview])), [usable]);
  useEffect(() => {
    const todo = lookIds.filter((id) => !compared.has(id));
    const id = todo[0];
    if (id === undefined) return;
    let cancelled = false;
    void (async () => {
      let look: PhotoLook | undefined;
      try {
        const blob = previews.get(id) ?? (await loadThumbRef.current?.(id));
        look = blob ? await photoLook(blob) : undefined;
      } catch {
        look = undefined;
      }
      await yieldToUi();
      if (cancelled) return;
      if (look) setLooks((current) => new Map(current).set(id, look));
      setCompared((current) => new Set(current).add(id));
    })();
    return () => {
      cancelled = true;
    };
  }, [lookIds, compared, previews]);
  const comparedCount = lookIds.filter((id) => compared.has(id)).length;
  const comparing = comparedCount < lookIds.length;

  // 추정이 필요한 사진을 올린 순서·비슷함·일정으로 놓고 흐름을 다시 그려요
  const sequencedRun = useMemo(() => {
    if (!baseFlow || comparing || (lookIds.length === 0 && named.size === 0)) return null;
    const result = sequenceFlow({
      inputs,
      named,
      fileNames,
      looks,
      base: baseFlow,
      days: target.days,
      ...(target.point ? { point: target.point } : {}),
      ...(target.schedule ? { schedule: target.schedule } : {}),
      ...(tightness !== 'auto' ? { tightness } : {}),
      flip,
      earlier: withEarlier ? earlier : [],
    });
    return { flow: runPhotoFlow(result.inputs, trip, options), result };
  }, [baseFlow, comparing, lookIds, named, inputs, fileNames, looks, target, tightness, flip, withEarlier, earlier, trip, options]);
  const flow = sequencedRun?.flow ?? baseFlow;
  const edited = useMemo(() => (flow ? applyOps(flow, ops) : null), [flow, ops]);

  // 미리보기 사진 주소: 분석이 끝난 사진마다 한 번 만들고, 사진을 다시 고르면 지난 사진 것을, 화면을 닫을 때 모두 돌려줘요
  const thumbsRef = useRef(new Map<string, string>());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const map = thumbsRef.current;
    let changed = false;
    const current = new Set(items.filter((item) => item.photo).map((item) => item.id));
    for (const [id, url] of map) {
      if (current.has(id)) continue;
      URL.revokeObjectURL(url);
      map.delete(id);
      changed = true;
    }
    for (const item of items) {
      if (item.photo && !map.has(item.id)) {
        map.set(item.id, URL.createObjectURL(item.photo.preview));
        changed = true;
      }
    }
    if (changed) setThumbs(new Map(map));
  }, [items]);
  useEffect(() => {
    const map = thumbsRef.current;
    return () => {
      map.forEach((url) => URL.revokeObjectURL(url));
      map.clear();
    };
  }, []);

  return {
    phase,
    setPhase,
    items,
    overflow,
    start,
    stopAnalysis,
    analysed: items.filter((item) => item.state === 'done' || item.state === 'failed').length,
    usable,
    flow,
    edited,
    ops,
    addOp: useCallback((op: FlowOp) => setOps((list) => [...list, op]), []),
    undoOp: useCallback(() => setOps((list) => list.slice(0, -1)), []),
    lateNightMode,
    setLateNightMode,
    deviceOffsets,
    setDeviceOffset: useCallback((device: string, minutes: number) => setDeviceOffsets((current) => ({ ...current, [device]: minutes })), []),
    answered,
    answer: useCallback((key: string) => setAnswered((current) => new Set(current).add(key)), []),
    visits,
    setVisit: useCallback((key: string, value: boolean) => setVisits((current) => ({ ...current, [key]: value })), []),
    thumbs,
    sequenced: sequencedRun?.result.placed ?? EMPTY_PLACED,
    sequence: sequencedRun?.result ?? null,
    namedCount: named.size,
    undatedCount,
    suggestedTrip: baseFlow?.suggestedTrip,
    tightness,
    setTightness,
    flip,
    setFlip,
    earlierCount,
    withEarlier,
    setWithEarlier,
    anyRealTime: (baseFlow?.stats.withTime ?? 0) > 0,
    copyableCount,
    includeCopies,
    setIncludeCopies: setIncludeDuplicates,
    comparing: comparing ? { done: comparedCount, total: lookIds.length } : null,
  };
}

const EMPTY_PLACED: ReadonlyMap<string, SequencedPhoto> = new Map();
