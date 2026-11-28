/**
 * 사진 위치를 읽는 네이티브 방법들. 결과는 화면에만 보여 주고 어디에도 보내지 않아요.
 * (5번 WebView 방법은 WebViewLab.tsx에 있어요.)
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { AssetField, MediaType, Query, requestPermissionsAsync } from 'expo-media-library';
import * as LegacyMediaLibrary from 'expo-media-library/legacy';
import { PermissionsAndroid, Platform } from 'react-native';

import { formatMillis, missingReason, readExifFromBytes, readExifFromMap } from './exif';
import type { LocationReading, MethodInfo, MethodResult, PhotoReport } from './types';

const LATEST_COUNT = 20;

export const METHODS = {
  pickerDefault: {
    id: '1',
    title: '1. 이미지 피커 (기본: 시스템 사진 선택 도구)',
    description: 'expo-image-picker launchImageLibraryAsync({ exif: true }). Android 13+에서는 시스템 Photo Picker가 열려요.',
  },
  pickerLegacy: {
    id: '2',
    title: '2. 이미지 피커 (legacy: true)',
    description: 'expo-image-picker의 Android 전용 legacy 옵션. Photo Picker 대신 ACTION_GET_CONTENT(파일·갤러리 앱 선택)로 열려요.',
  },
  mediaLibrary: {
    id: '3a',
    title: '3a. 미디어 라이브러리 (새 API: Query)',
    description: `권한(사진 + 사진 위치 ACCESS_MEDIA_LOCATION)을 받고 최근 사진 ${LATEST_COUNT}장을 Query로 가져와 asset.getLocation()·getExif()로 읽어요.`,
  },
  mediaLibraryLegacy: {
    id: '3b',
    title: '3b. 미디어 라이브러리 (legacy: getAssetInfoAsync)',
    description: `expo-media-library/legacy로 최근 사진 ${LATEST_COUNT}장을 가져와 getAssetInfoAsync()의 location·exif를 읽어요. SDK 58의 기본 import에서는 이 함수가 막혀 있어 legacy 경로를 써요.`,
  },
  documentCopy: {
    id: '4a',
    title: '4a. 문서 선택 (image/*, 캐시로 복사)',
    description: 'expo-document-picker(type image/*, copyToCacheDirectory: true) → expo-file-system File.bytes() → exifr.',
  },
  documentDirect: {
    id: '4b',
    title: '4b. 문서 선택 (image/*, 복사 없이 content:// 직접)',
    description: 'expo-document-picker(copyToCacheDirectory: false) → content:// URI를 File.bytes()로 바로 읽기 → exifr.',
  },
} satisfies Record<string, MethodInfo>;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** 파일 바이트를 읽어 exifr로 위치를 찾아요. 실패해도 이유를 남겨요. */
async function readFileReading(uri: string, via: string): Promise<{ reading: LocationReading; takenAt?: string; device?: string; size?: number }> {
  try {
    const bytes = await new File(uri).bytes();
    const facts = await readExifFromBytes(bytes);
    const reading: LocationReading = { via, lat: facts.lat, lng: facts.lng, error: missingReason(facts) };
    return { reading, takenAt: facts.takenAt, device: facts.device, size: bytes.length };
  } catch (error) {
    return { reading: { via, error: `파일을 못 읽었어요: ${errorText(error)}` } };
  }
}

/** Android 10+의 사진 위치 권한(ACCESS_MEDIA_LOCATION) 상태. */
export async function checkMediaLocationPermission(): Promise<string> {
  if (Platform.OS !== 'android') return `해당 없음 (${Platform.OS})`;
  if (typeof Platform.Version === 'number' && Platform.Version < 29) return `해당 없음 (Android API ${Platform.Version})`;
  try {
    const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_MEDIA_LOCATION);
    return granted ? '허용됨' : '허용 안 됨';
  } catch (error) {
    return `확인 실패: ${errorText(error)}`;
  }
}

async function runImagePicker(legacy: boolean): Promise<MethodResult> {
  const via = legacy ? '피커 EXIF (legacy)' : '피커 EXIF';
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: 10,
    exif: true,
    quality: 1,
    legacy,
  });
  if (result.canceled) return { status: 'canceled', photos: [], notes: [] };
  const photos: PhotoReport[] = [];
  for (const asset of result.assets) {
    const fromMap = readExifFromMap(asset.exif as Record<string, unknown> | null | undefined);
    const mapReading: LocationReading = { via, lat: fromMap.lat, lng: fromMap.lng };
    if (fromMap.empty) mapReading.error = 'exif 칸이 비었어요';
    const file = await readFileReading(asset.uri, '돌려받은 파일 바이트 (exifr)');
    photos.push({
      name: asset.fileName ?? asset.uri.split('/').pop() ?? '(이름 없음)',
      uri: asset.uri,
      takenAt: fromMap.takenAt ?? file.takenAt,
      device: fromMap.device ?? file.device,
      readings: [mapReading, file.reading],
      notes: [
        `assetId: ${asset.assetId ?? '없음'}`,
        `mime: ${asset.mimeType ?? '?'}`,
        `크기: ${asset.fileSize ?? file.size ?? '?'} B`,
        `${asset.width}x${asset.height}`,
      ],
    });
  }
  return { status: 'done', photos, notes: [] };
}

export function runPickerDefault(): Promise<MethodResult> {
  return runImagePicker(false);
}

export function runPickerLegacy(): Promise<MethodResult> {
  return runImagePicker(true);
}

export async function runMediaLibrary(): Promise<MethodResult> {
  const permission = await requestPermissionsAsync(false, ['photo']);
  const notes = [`사진 권한: ${permission.status}${permission.accessPrivileges ? ` (${permission.accessPrivileges})` : ''}`, `사진 위치 권한: ${await checkMediaLocationPermission()}`];
  if (!permission.granted) return { status: 'error', photos: [], notes, error: '사진 권한이 없어요' };
  const assets = await new Query()
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
    .limit(LATEST_COUNT)
    .exe();
  const photos: PhotoReport[] = [];
  for (const asset of assets) {
    const readings: LocationReading[] = [];
    let name = asset.id;
    let uri = asset.id;
    let takenAt: string | undefined;
    let device: string | undefined;
    try {
      name = await asset.getFilename();
      takenAt = formatMillis(await asset.getCreationTime());
    } catch (error) {
      notes.push(`${asset.id}: 이름·시각 실패 ${errorText(error)}`);
    }
    try {
      const location = await asset.getLocation();
      readings.push({ via: 'asset.getLocation()', lat: location?.latitude, lng: location?.longitude });
    } catch (error) {
      readings.push({ via: 'asset.getLocation()', error: errorText(error) });
    }
    try {
      const exif = readExifFromMap(await asset.getExif());
      readings.push({ via: 'asset.getExif()', lat: exif.lat, lng: exif.lng, error: exif.empty ? 'exif 비었어요' : undefined });
      if (exif.takenAt) takenAt = `${exif.takenAt} (EXIF) / ${takenAt ?? '?'} (저장소)`;
      device = exif.device;
    } catch (error) {
      readings.push({ via: 'asset.getExif()', error: errorText(error) });
    }
    try {
      uri = await asset.getUri();
      const file = await readFileReading(uri, 'getUri() 파일 바이트 (exifr)');
      readings.push(file.reading);
      device ??= file.device;
    } catch (error) {
      readings.push({ via: 'getUri() 파일 바이트 (exifr)', error: errorText(error) });
    }
    photos.push({ name, uri, takenAt, device, readings, notes: [`id: ${asset.id}`] });
  }
  return { status: 'done', photos, notes };
}

export async function runMediaLibraryLegacy(): Promise<MethodResult> {
  const permission = await LegacyMediaLibrary.requestPermissionsAsync(false, ['photo']);
  const notes = [`사진 권한(legacy): ${permission.status}${permission.accessPrivileges ? ` (${permission.accessPrivileges})` : ''}`, `사진 위치 권한: ${await checkMediaLocationPermission()}`];
  if (!permission.granted) return { status: 'error', photos: [], notes, error: '사진 권한이 없어요' };
  const page = await LegacyMediaLibrary.getAssetsAsync({
    first: LATEST_COUNT,
    mediaType: LegacyMediaLibrary.MediaType.photo,
    sortBy: [[LegacyMediaLibrary.SortBy.creationTime, false]],
  });
  const photos: PhotoReport[] = [];
  for (const asset of page.assets) {
    const readings: LocationReading[] = [];
    let takenAt = formatMillis(asset.creationTime);
    let device: string | undefined;
    let uri = asset.uri;
    try {
      const info = await LegacyMediaLibrary.getAssetInfoAsync(asset);
      readings.push({ via: 'getAssetInfoAsync().location', lat: info.location?.latitude, lng: info.location?.longitude });
      const exif = readExifFromMap(info.exif as Record<string, unknown> | undefined);
      readings.push({ via: 'getAssetInfoAsync().exif', lat: exif.lat, lng: exif.lng, error: exif.empty ? 'exif 비었어요' : undefined });
      if (exif.takenAt) takenAt = `${exif.takenAt} (EXIF) / ${takenAt ?? '?'} (저장소)`;
      device = exif.device;
      if (info.localUri) uri = info.localUri;
    } catch (error) {
      readings.push({ via: 'getAssetInfoAsync()', error: errorText(error) });
    }
    photos.push({ name: asset.filename, uri, takenAt, device, readings, notes: [`id: ${asset.id}`] });
  }
  return { status: 'done', photos, notes };
}

async function runDocumentPicker(copyToCacheDirectory: boolean): Promise<MethodResult> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', multiple: true, copyToCacheDirectory });
  if (result.canceled) return { status: 'canceled', photos: [], notes: [] };
  const photos: PhotoReport[] = [];
  for (const asset of result.assets) {
    const file = await readFileReading(asset.uri, copyToCacheDirectory ? '캐시 복사본 바이트 (exifr)' : 'content:// 바이트 (exifr)');
    photos.push({
      name: asset.name,
      uri: asset.uri,
      takenAt: file.takenAt,
      device: file.device,
      readings: [file.reading],
      notes: [`mime: ${asset.mimeType ?? '?'}`, `크기: ${asset.size ?? file.size ?? '?'} B`],
    });
  }
  return { status: 'done', photos, notes: [] };
}

export function runDocumentCopy(): Promise<MethodResult> {
  return runDocumentPicker(true);
}

export function runDocumentDirect(): Promise<MethodResult> {
  return runDocumentPicker(false);
}
