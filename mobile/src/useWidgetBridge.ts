/**
 * WebView↔앱 홈 화면 위젯 연결 v1 (앱 쪽 실행부, iOS만). 규칙은 widgetBridge.ts의 순수 함수가 정하고,
 * 여기서는 expo-widgets·파일 기능만 불러요.
 * - widget.snapshot_v1: 웹이 만든 시각별 시간표를 다시 확인하고 위젯 시간표(WidgetKit timeline)로 넘겨요.
 *   이번 시간표에 없는 사진 파일은 공유 폴더에서 지우고, 아직 없는 사진 id를 missing으로 알려요.
 * - widget.photo_v1: 웹이 보낸 썸네일(JPEG)을 App Group 공유 폴더(widgetsDirectory/trip-photos)에 저장하고
 *   마지막 시간표로 위젯을 다시 그려요. 마지막 시간표에 있는 사진 id만 받아요.
 * 앱 host 화면이 보낸 메시지만 받아요. 사진 내용·메모는 기록하지 않아요.
 * expo-widgets·@expo/ui는 안드로이드 빌드에 넣지 않아서(package.json expo.autolinking.android.exclude) iOS에서만 불러와요.
 * 위젯 화면(widgets/TripWidget.tsx)은 앱이 처음 createWidget을 부를 때 위젯 쪽에 저장돼요 — 그래서 앱이 뜨면 바로 불러요.
 */
import { Directory, File } from 'expo-file-system';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import type { WebViewMessageEvent } from 'react-native-webview';

import { isAppPageUrl, replyScript } from './authBridge';
import {
  PHOTO_DIR,
  WIDGET_PHOTO,
  WIDGET_SNAPSHOT,
  type WidgetProps,
  type WidgetReply,
  type WidgetSnapshot,
  missingPhotos,
  parseWidgetMessage,
  photoFileName,
  photosToRemove,
  placeholderWidgetProps,
  timelineFor,
  widgetCapabilitiesFor,
  widgetFailReply,
  widgetOkReply,
  widgetSchemeFor,
} from './widgetBridge';

const isIos = Platform.OS === 'ios';
/** 웹에 알릴 위젯 기능 (바뀌지 않는 배열) */
const CAPABILITIES: readonly string[] = isIos ? widgetCapabilitiesFor('ios') : [];

type LoadedWidget = {
  update: (entries: { date: Date; props: WidgetProps }[]) => void;
  folder: Directory;
  scheme: string;
};

/** 앱 실행 동안 한 번만 위젯을 만들어요 */
let loading: Promise<LoadedWidget> | null = null;
/** 마지막으로 받은(확인을 마친) 시간표 — 사진이 도착하면 이것으로 다시 그려요 */
let lastSnapshot: WidgetSnapshot | null = null;
/** 메시지를 하나씩 처리해요(파일 목록과 시간표가 서로 어긋나지 않게) */
let queue: Promise<void> = Promise.resolve();

function appScheme(): string {
  try {
    return widgetSchemeFor(Linking.collectManifestSchemes());
  } catch {
    return widgetSchemeFor([]);
  }
}

function loadWidget(): Promise<LoadedWidget> {
  if (!loading) {
    loading = (async () => {
      const [{ createWidget, widgetsDirectory }, { TRIP_WIDGET_NAME, TripWidgetLayout }] = await Promise.all([
        import('expo-widgets'),
        import('./widgets/TripWidget'),
      ]);
      const scheme = appScheme();
      const widget = createWidget<WidgetProps>(TRIP_WIDGET_NAME, TripWidgetLayout, placeholderWidgetProps(scheme));
      const folder = new Directory(widgetsDirectory, PHOTO_DIR);
      return { update: (entries) => widget.updateTimeline(entries), folder, scheme };
    })();
    loading.catch(() => {
      // 다음 메시지 때 다시 시도해요
      loading = null;
    });
  }
  return loading;
}

function ensureFolder(folder: Directory): void {
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
}

/** 공유 폴더에 있는 사진 파일 이름 */
function listPhotoFiles(folder: Directory): string[] {
  if (!folder.exists) return [];
  return folder
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .map((file) => file.name);
}

function deletePhotoFiles(folder: Directory, names: readonly string[]): void {
  for (const name of names) {
    try {
      const file = new File(folder, name);
      if (file.exists) file.delete();
    } catch {
      /* 다음 시간표 때 다시 지워요 */
    }
  }
}

function redraw(loaded: LoadedWidget, snapshot: WidgetSnapshot, files: readonly string[]): void {
  loaded.update(timelineFor(snapshot, loaded.scheme, loaded.folder.uri, files));
}

async function applySnapshot(id: string, snapshot: WidgetSnapshot): Promise<WidgetReply> {
  const loaded = await loadWidget();
  ensureFolder(loaded.folder);
  const before = listPhotoFiles(loaded.folder);
  const stale = photosToRemove(before, snapshot.photoIds);
  deletePhotoFiles(loaded.folder, stale);
  const files = before.filter((name) => !stale.includes(name));
  lastSnapshot = snapshot;
  redraw(loaded, snapshot, files);
  return widgetOkReply(id, missingPhotos(snapshot, files));
}

async function savePhoto(id: string, photoId: string, data: string): Promise<WidgetReply> {
  const snapshot = lastSnapshot;
  if (!snapshot || !snapshot.photoIds.includes(photoId)) return widgetFailReply(id, 'invalid');
  const loaded = await loadWidget();
  ensureFolder(loaded.folder);
  const file = new File(loaded.folder, photoFileName(photoId));
  file.write(data, { encoding: 'base64' });
  redraw(loaded, snapshot, listPhotoFiles(loaded.folder));
  return widgetOkReply(id);
}

type Options = {
  /** 앱이 띄운 웹 host */
  appHost: string;
  /** 응답 코드를 지금 WebView에 넣어요 */
  inject: (script: string) => void;
};

export type WidgetBridge = {
  /** useAuthBridge의 extraCapabilities로 넘겨 웹에 알려요 */
  capabilities: readonly string[];
  onMessage: (event: WebViewMessageEvent) => void;
};

export function useWidgetBridge({ appHost, inject }: Options): WidgetBridge {
  const latest = useRef({ appHost, inject });
  latest.current = { appHost, inject };

  // 앱이 뜨면 위젯 화면을 위젯 쪽에 저장해요(웹이 시간표를 보내기 전에도 위젯이 빈 칸이 아니게)
  useEffect(() => {
    if (isIos) void loadWidget().catch(() => undefined);
  }, []);

  const reply = useCallback((message: WidgetReply) => {
    latest.current.inject(replyScript(message, latest.current.appHost));
  }, []);

  const run = useCallback(
    (id: string, work: () => Promise<WidgetReply>) => {
      queue = queue.then(async () => {
        try {
          reply(await work());
        } catch {
          reply(widgetFailReply(id, 'error'));
        }
      });
    },
    [reply],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (!isIos) return;
      // 앱 host 화면이 보낸 것만 받아요(다른 사이트·iframe은 무시)
      if (!isAppPageUrl(event.nativeEvent.url, latest.current.appHost)) return;
      const message = parseWidgetMessage(event.nativeEvent.data, 'ios');
      if (!message) return;
      switch (message.type) {
        case WIDGET_SNAPSHOT:
          run(message.id, () => applySnapshot(message.id, message.snapshot));
          return;
        case WIDGET_PHOTO:
          run(message.id, () => savePhoto(message.id, message.photoId, message.data));
          return;
        case 'invalid':
          reply(widgetFailReply(message.id, 'invalid'));
          return;
      }
    },
    [reply, run],
  );

  return { capabilities: CAPABILITIES, onMessage };
}
