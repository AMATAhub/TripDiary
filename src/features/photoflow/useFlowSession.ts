/**
 * 사진 흐름 한 번(고르기 → 분석 → 미리보기 → 확인)의 상태.
 * 분석은 기존 가져오기와 같은 어댑터(photoPlatform.analyse)를 한 장씩, 사이사이 화면에 양보하며 돌려요.
 * 저장 전에는 아무것도 저장하지 않아요.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LocalDate } from '@/domain/date';
import type { TripFlow } from '@/domain/photoFlow';
import { type PhotoFeature, type SequencePoint, type SequencedPhoto, featureFromPixels, sequenceInputs } from '@/domain/photoSequence';
import type { MatchThresholds } from '@/domain/photoMatch';
import { type PhotoMeta, type Trip, newId } from '@/domain/types';
import { tinyPixels } from '@/platform/imageResize';
import { type AnalysedPhoto, type PhotoFailure, photoPlatform, yieldToUi } from '@/platform/photos';
import { flowInput, runPhotoFlow } from './engine';
import { type EditedFlow, type FlowOp, applyOps } from './flowEdit';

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
  /** 촬영 시각이 없어 올린 순서·비슷함으로 놓은 사진 (저장할 때 추정 위치로 남겨요) */
  sequenced: ReadonlyMap<string, SequencedPhoto>;
  /** 시각 없는 사진의 비슷함을 아직 살펴보는 중 */
  comparing: boolean;
  /** 순서 그리기 전, 촬영 시각을 아는 사진이 있는지 (없으면 여행 기간을 사진으로 알 수 없어요) */
  anyRealTime: boolean;
  /** 다른 여행에 이미 가져온 사진 수와, 이번에 함께 담는지 */
  copyableCount: number;
  includeCopies: boolean;
  setIncludeCopies: (value: boolean) => void;
}

/** 시각 없는 사진을 놓을 날들과 위치를 모를 때 자리 잡을 곳 (없으면 놓지 않아요) */
export interface SequenceTarget {
  days: readonly LocalDate[];
  point: SequencePoint;
}

export function useFlowSession({ trip, trips, allPhotos, thresholds, sequenceFor }: { trip: Trip | null; trips: readonly Trip[]; allPhotos: readonly PhotoMeta[]; thresholds: MatchThresholds; /** 시각 없는 사진을 놓을 곳 (순서 그리기를 끄면 null) — 사진이 제안한 여행(순서 그리기 전)을 받아요 */ sequenceFor?: (base: TripFlow) => SequenceTarget | null }): FlowSession {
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
  /** 시각 없는 사진의 비슷함 특징과 살펴본 사진 */
  const [features, setFeatures] = useState<ReadonlyMap<string, PhotoFeature>>(() => new Map());
  const [compared, setCompared] = useState<ReadonlySet<string>>(() => new Set());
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
    setFeatures(new Map());
    setIncludeDuplicates(undefined);
    setCompared(new Set());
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
  const inputs = useMemo(() => (ready ? usable.map((item) => flowInput(item.id, (item.photo as AnalysedPhoto).facts)) : []), [ready, usable]);
  const options = useMemo(() => ({ thresholds, deviceOffsets, ...(lateNightMode ? { lateNightMode } : {}) }), [thresholds, deviceOffsets, lateNightMode]);
  const baseFlow = useMemo(() => (ready ? runPhotoFlow(inputs, trip, options) : null), [ready, inputs, trip, options]);

  // 촬영 시각이 없는 사진: 작은 사진으로 비슷함 특징을 한 장씩 읽어요 (기기 안에서만)
  const noTimeIds = useMemo(() => baseFlow?.noTimePhotoIds ?? [], [baseFlow]);
  useEffect(() => {
    const todo = noTimeIds.filter((id) => !compared.has(id));
    if (todo.length === 0) return;
    let cancelled = false;
    const previews = new Map(usable.map((item) => [item.id, item.photo?.preview]));
    void (async () => {
      const found = new Map<string, PhotoFeature>();
      for (const id of todo) {
        if (cancelled) return;
        const preview = previews.get(id);
        const pixels = preview ? await tinyPixels(preview) : null;
        const feature = pixels ? featureFromPixels(pixels) : null;
        if (feature) found.set(id, feature);
        await yieldToUi();
      }
      if (cancelled) return;
      setFeatures((current) => new Map([...current, ...found]));
      setCompared((current) => new Set([...current, ...todo]));
    })();
    return () => {
      cancelled = true;
    };
  }, [noTimeIds, compared, usable]);
  const comparing = noTimeIds.some((id) => !compared.has(id));

  // 시각 없는 사진을 올린 순서·비슷함으로 고른 날들에 놓고 흐름을 다시 그려요
  const sequence = useMemo(() => (baseFlow && sequenceFor ? sequenceFor(baseFlow) : null), [baseFlow, sequenceFor]);
  const sequencedRun = useMemo(() => {
    if (!baseFlow || !sequence || sequence.days.length === 0 || noTimeIds.length === 0 || comparing) return null;
    const noTime = new Set(noTimeIds);
    const result = sequenceInputs(inputs.filter((input) => noTime.has(input.id)), features, sequence.days, sequence.point);
    const replaced = new Map(result.inputs.map((input) => [input.id, input]));
    return { flow: runPhotoFlow(inputs.map((input) => replaced.get(input.id) ?? input), trip, options), placed: result.placed };
  }, [baseFlow, sequence, noTimeIds, comparing, inputs, features, trip, options]);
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
    sequenced: sequencedRun?.placed ?? EMPTY_PLACED,
    anyRealTime: (baseFlow?.stats.withTime ?? 0) > 0,
    copyableCount,
    includeCopies,
    setIncludeCopies: setIncludeDuplicates,
    comparing,
  };
}

const EMPTY_PLACED: ReadonlyMap<string, SequencedPhoto> = new Map();
