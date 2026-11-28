/** 실험 결과 모양. 앱 안에서만 쓰고 어디에도 보내지 않아요. */

/** 한 장의 사진에서 위치를 읽은 한 가지 경로 (예: 피커가 준 EXIF, 파일 바이트를 exifr로 읽기). */
export type LocationReading = {
  via: string;
  lat?: number;
  lng?: number;
  /** 못 읽었을 때 이유 (예: 파일을 못 엶) */
  error?: string;
};

export type PhotoReport = {
  name: string;
  uri: string;
  /** 촬영 시각 (EXIF 벽시계 그대로 또는 미디어 저장소 시각) */
  takenAt?: string;
  /** EXIF Make / Model */
  device?: string;
  readings: LocationReading[];
  /** 그 밖에 남길 사실 (MIME, 크기 등) */
  notes: string[];
};

export type RunStatus = 'idle' | 'running' | 'done' | 'canceled' | 'error';

export type MethodResult = {
  status: RunStatus;
  photos: PhotoReport[];
  error?: string;
  /** 실행 전후 상태 메모 (권한 결과 등) */
  notes: string[];
};

export const EMPTY_RESULT: MethodResult = { status: 'idle', photos: [], notes: [] };

export type MethodInfo = {
  id: string;
  title: string;
  description: string;
};
