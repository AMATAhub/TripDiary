/**
 * WebView↔앱 사진 연결 v1 (앱 쪽 실행부, iOS만). 규칙은 photoBridge.ts의 순수 함수가 정하고, 여기서는 Expo 기능만 불러요.
 * - photos.pick_v1: 시스템 사진 선택기(PHPicker, expo-image-picker)를 열어요. 사진 보관함 권한을 처음 한 번 물어요
 *   (Info.plist 문구는 app.json). 거부해도 선택기는 그대로 열려요(PHPicker는 권한이 없어도 돼요). 권한이 있으면
 *   고른 사진의 PHAsset 위치(expo-media-library)를 함께 알려 줘요 — 파일 EXIF에 위치가 빠진 경우 웹이 채워요.
 *   고른 파일은 선택기가 앱 캐시에 복사한 JPEG(호환 표현: HEIC는 시스템이 JPEG로 바꿔 줘요)예요. 웹은 HEIC를 열지 못해요.
 * - photos.read_v1: 웹이 ref·offset·length로 파일 조각을 달라고 하면 base64로 돌려줘요. 자기가 준 ref만 읽어요.
 * 안드로이드는 이 기능을 알리지 않아요(웹 파일 고르기로도 GPS가 남아요, photoPermission.tsx). expo-image-picker는
 * 안드로이드 빌드에 넣지 않아서(package.json expo.autolinking.android.exclude) iOS에서만 불러와요.
 * 사진 내용·위치는 기록하지 않아요.
 */
import { File, FileMode } from 'expo-file-system';
import { Asset, getPermissionsAsync, requestPermissionsAsync, type GranularPermission } from 'expo-media-library';
import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import type { WebViewMessageEvent } from 'react-native-webview';

import { isAppPageUrl, replyScript } from './authBridge';
import {
  FILE_MAX_BYTES,
  PHOTOS_CHUNK,
  PHOTOS_PICK,
  PHOTOS_READ,
  PHOTOS_RESULT,
  type PhotoLocation,
  type PhotoReply,
  type PickedPhoto,
  RefTable,
  cleanLocation,
  cleanPhotoName,
  makeRef,
  parsePhotoMessage,
  photoCapabilitiesFor,
  photoFailReply,
  photoMime,
  readWindow,
  toBase64,
} from './photoBridge';

const isIos = Platform.OS === 'ios';
/** 웹에 알릴 사진 기능 (바뀌지 않는 배열) */
const CAPABILITIES: readonly string[] = isIos ? photoCapabilitiesFor('ios') : [];
/** app.json의 expo-media-library granularPermissions와 같아요 */
const PHOTO_ONLY: GranularPermission[] = ['photo'];

/** 앱 실행 동안 고른 사진의 ref → 캐시 파일 */
const refs = new RefTable();

function randomBytes(): Uint8Array {
  const bytes = new Uint8Array(16);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
    return bytes;
  }
  // ref는 비밀 값이 아니에요(앱 host 화면의 메시지만 받고, 자기가 준 ref만 읽어요). 겹치지만 않으면 돼요.
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return bytes;
}

function forgetFiles(uris: string[]): void {
  for (const uri of uris) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      /* 캐시라 시스템이 나중에 지워요 */
    }
  }
}

/** 사진 보관함 읽기 권한. 처음이면 한 번 물어요. 거부·오류면 false(선택기는 그대로 열어요). */
async function ensureLibraryAccess(): Promise<boolean> {
  try {
    const current = await getPermissionsAsync(false, PHOTO_ONLY);
    if (current.granted) return true;
    if (current.status !== 'undetermined') return false;
    const asked = await requestPermissionsAsync(false, PHOTO_ONLY);
    return asked.granted;
  } catch {
    return false;
  }
}

async function readAssetLocation(assetId: string): Promise<PhotoLocation | undefined> {
  try {
    // iOS Asset id는 'ph://<PHAsset localIdentifier>' 모양이에요(expo-media-library Asset.swift)
    const location = await new Asset(`ph://${assetId}`).getLocation();
    return cleanLocation(location);
  } catch {
    return undefined;
  }
}

function fileSize(uri: string, reported: number | undefined): number {
  if (typeof reported === 'number' && Number.isFinite(reported) && reported > 0) return reported;
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

type Options = {
  /** 앱이 띄운 웹 host */
  appHost: string;
  /** 응답 코드를 지금 WebView에 넣어요 */
  inject: (script: string) => void;
};

export type PhotoBridge = {
  /** useAuthBridge의 extraCapabilities로 넘겨 웹에 알려요 */
  capabilities: readonly string[];
  onMessage: (event: WebViewMessageEvent) => void;
};

export function usePhotoBridge({ appHost, inject }: Options): PhotoBridge {
  const busy = useRef(false);
  const latest = useRef({ appHost, inject });
  latest.current = { appHost, inject };

  const reply = useCallback((message: PhotoReply) => {
    latest.current.inject(replyScript(message, latest.current.appHost));
  }, []);

  const pick = useCallback(
    async (id: string, max: number) => {
      if (!isIos) return reply(photoFailReply(PHOTOS_RESULT, id, 'invalid'));
      if (busy.current) return reply(photoFailReply(PHOTOS_RESULT, id, 'busy'));
      busy.current = true;
      try {
        const ImagePicker = await import('expo-image-picker');
        const canReadLibrary = await ensureLibraryAccess();
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          selectionLimit: max,
          allowsEditing: false,
          quality: 1,
          exif: false,
          base64: false,
          // 웹은 HEIC를 열지 못해서 시스템이 JPEG로 바꾼 표현을 받아요(quality 1이면 그 바이트를 그대로 저장해요)
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        });
        if (result.canceled) {
          reply(photoFailReply(PHOTOS_RESULT, id, 'cancel'));
          return;
        }
        const photos: PickedPhoto[] = [];
        for (const [index, asset] of result.assets.slice(0, max).entries()) {
          if (asset.type && asset.type !== 'image') continue;
          const size = fileSize(asset.uri, asset.fileSize);
          const ref = makeRef(randomBytes());
          forgetFiles(refs.add(ref, asset.uri, size));
          const name = cleanPhotoName(asset.fileName, asset.uri, index);
          const photo: PickedPhoto = { ref, name, mime: photoMime(asset.mimeType, name), size };
          const location = canReadLibrary && asset.assetId ? await readAssetLocation(asset.assetId) : undefined;
          if (location) photo.location = location;
          photos.push(photo);
        }
        reply({ type: PHOTOS_RESULT, id, ok: true, photos });
      } catch {
        reply(photoFailReply(PHOTOS_RESULT, id, 'error'));
      } finally {
        busy.current = false;
      }
    },
    [reply],
  );

  const read = useCallback(
    (id: string, ref: string, offset: number, length: number) => {
      const entry = refs.get(ref);
      if (!entry) return reply(photoFailReply(PHOTOS_CHUNK, id, 'invalid'));
      try {
        const file = new File(entry.uri);
        const size = file.size ?? entry.size;
        if (!file.exists || size > FILE_MAX_BYTES) return reply(photoFailReply(PHOTOS_CHUNK, id, 'invalid'));
        const range = readWindow(offset, length, size);
        if (!range) return reply(photoFailReply(PHOTOS_CHUNK, id, 'invalid'));
        const handle = file.open(FileMode.ReadOnly);
        let bytes: Uint8Array;
        try {
          handle.offset = range.offset;
          bytes = range.length > 0 ? handle.readBytesSync(range.length) : new Uint8Array(0);
        } finally {
          handle.close();
        }
        reply({ type: PHOTOS_CHUNK, id, ok: true, offset: range.offset, data: toBase64(bytes), eof: range.offset + bytes.length >= size });
      } catch {
        reply(photoFailReply(PHOTOS_CHUNK, id, 'error'));
      }
    },
    [reply],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (!isIos) return;
      // 앱 host 화면이 보낸 것만 받아요(다른 사이트·iframe은 무시)
      if (!isAppPageUrl(event.nativeEvent.url, latest.current.appHost)) return;
      const message = parsePhotoMessage(event.nativeEvent.data, 'ios');
      if (!message) return;
      switch (message.type) {
        case PHOTOS_PICK:
          void pick(message.id, message.max);
          return;
        case PHOTOS_READ:
          read(message.id, message.ref, message.offset, message.length);
          return;
        case 'invalid':
          reply(photoFailReply(message.replyType, message.id, 'invalid'));
          return;
      }
    },
    [pick, read, reply],
  );

  return { capabilities: CAPABILITIES, onMessage };
}
