/**
 * 사진 흐름 한 번(고르기 → 분석 → 미리보기 → 확인)의 상태.
 * 분석은 기존 가져오기와 같은 어댑터(photoPlatform.analyse)를 한 장씩, 사이사이 화면에 양보하며 돌려요.
 * 저장 전에는 아무것도 저장하지 않아요.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TripFlow } from '@/domain/photoFlow';
import type { MatchThresholds } from '@/domain/photoMatch';
import { type PhotoMeta, type Trip, newId } from '@/domain/types';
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
}

export function useFlowSession({ trip, trips, allPhotos, thresholds }: { trip: Trip | null; trips: readonly Trip[]; allPhotos: readonly PhotoMeta[]; thresholds: MatchThresholds }): FlowSession {
  const [phase, setPhase] = useState<FlowPhase>('pick');
  const [files, setFiles] = useState<File[] | null>(null);
  const [items, setItems] = useState<FlowItem[]>([]);
  const [ops, setOps] = useState<FlowOp[]>([]);
  const [lateNightMode, setLateNightMode] = useState<'previous-day' | 'same-day'>();
  const [deviceOffsets, setDeviceOffsets] = useState<Record<string, number>>({});
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [visits, setVisits] = useState<Record<string, boolean>>({});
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
    setFiles(picked);
    setPhase('analysing');
  }, [trips, allPhotos]);

  useEffect(() => {
    if (accepted.length === 0) return;
    let cancelled = false;
    const ids = accepted.map(() => newId('ph'));
    setItems(accepted.map((file, index) => ({ id: ids[index] as string, fileName: file.name || `사진 ${index + 1}`, state: 'waiting' })));
    const tripNames = new Map(knownRef.current.trips.map((item) => [item.id, item.name]));
    const known = new Map(knownRef.current.allPhotos.filter((photo) => photo.hash).map((photo) => [photo.hash, tripNames.get(photo.tripId) ?? '다른 여행']));
    const seen = new Set<string>();
    void (async () => {
      for (let index = 0; index < accepted.length; index += 1) {
        if (cancelled || stopRef.current) break;
        const id = ids[index] as string;
        setItems((list) => list.map((item) => (item.id === id ? { ...item, state: 'working' } : item)));
        const result = await photoPlatform.analyse(accepted[index] as File);
        if (cancelled) return;
        let duplicateOf: string | undefined;
        if (result.ok) {
          duplicateOf = known.get(result.photo.hash) ?? (seen.has(result.photo.hash) ? '이번에 고른 사진' : undefined);
          seen.add(result.photo.hash);
        }
        setItems((list) => list.map((item) => (item.id !== id ? item : result.ok ? { ...item, state: 'done', photo: result.photo, duplicateOf } : { ...item, state: 'failed', failure: result.failure })));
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

  const usable = useMemo(() => items.filter((item) => item.state === 'done' && item.photo && !item.duplicateOf), [items]);
  const ready = phase !== 'pick' && phase !== 'analysing';
  const inputs = useMemo(() => (ready ? usable.map((item) => flowInput(item.id, (item.photo as AnalysedPhoto).facts)) : []), [ready, usable]);
  const flow = useMemo(() => (ready ? runPhotoFlow(inputs, trip, { thresholds, deviceOffsets, ...(lateNightMode ? { lateNightMode } : {}) }) : null), [ready, inputs, trip, thresholds, deviceOffsets, lateNightMode]);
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
  };
}
