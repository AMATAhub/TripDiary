/**
 * 흐름 엔진 연결점 (화면 ↔ 엔진의 얇은 경계). 화면은 이 파일만 통해 공용 엔진(`@/domain/photoFlow`)을 불러요.
 */
import { type FlowPhotoInput, type PhotoFlowOptions, type TripFlow, buildPhotoFlow } from '@/domain/photoFlow';
import type { PhotoFacts } from '@/domain/photoMatch';
import type { Trip } from '@/domain/types';

export type FlowOptions = PhotoFlowOptions;

export function runPhotoFlow(photos: FlowPhotoInput[], trip: Trip | null, options?: FlowOptions): TripFlow {
  return buildPhotoFlow(photos, trip, options);
}

/** 사진 분석 결과(EXIF) → 엔진 입력. GPS 시각·기기는 EXIF에 있을 때만 들어가요. */
export function flowInput(id: string, facts: PhotoFacts): FlowPhotoInput {
  const input: FlowPhotoInput = { id };
  if (facts.takenAt) input.takenAt = facts.takenAt;
  if (facts.offset) input.offset = facts.offset;
  if (facts.lat !== undefined && facts.lng !== undefined) {
    input.lat = facts.lat;
    input.lng = facts.lng;
  }
  if (facts.gpsUtc) input.gpsUtc = facts.gpsUtc;
  if (facts.device) input.device = facts.device;
  return input;
}
