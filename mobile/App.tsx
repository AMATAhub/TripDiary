/**
 * 사진 위치 실험 빌드 (app/photo-location-lab 브랜치 전용, main에 합치지 않아요 — mobile/LAB.md).
 * 한 화면에 방법마다 카드가 있고, 고른 사진마다 촬영 시각·기기·GPS를 보여 줘요.
 */
import * as Clipboard from 'expo-clipboard';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';

import { formatLatLng } from './src/lab/exif';
import {
  METHODS,
  checkMediaLocationPermission,
  runDocumentCopy,
  runDocumentDirect,
  runMediaLibrary,
  runMediaLibraryLegacy,
  runPickerDefault,
  runPickerLegacy,
} from './src/lab/methods';
import { buildSummary, photoHasLocation, statusText } from './src/lab/summary';
import { EMPTY_RESULT, type MethodInfo, type MethodResult, type PhotoReport } from './src/lab/types';
import { TRIPDIARY_URL, TripDiaryWeb } from './src/lab/TripDiaryWeb';
import { WebViewLab, type WebViewKind } from './src/lab/WebViewLab';

type NativeKey = keyof typeof METHODS;
type Key = NativeKey | 'webImage' | 'webAny';

const WEB_METHODS: Record<'webImage' | 'webAny', MethodInfo> = {
  webImage: {
    id: '5a',
    title: '5a. WebView <input type=file accept="image/*">',
    description: 'react-native-webview 안 인라인 HTML의 파일 입력. 바이트를 postMessage로 앱에 보내 exifr로 읽어요.',
  },
  webAny: {
    id: '5b',
    title: '5b. WebView <input type=file accept="*/*">',
    description: '같은 WebView에서 accept="*/*"로 고르면 파일 선택 도구가 달라지는지 봐요.',
  },
};

const RUNNERS: Record<NativeKey, () => Promise<MethodResult>> = {
  pickerDefault: runPickerDefault,
  pickerLegacy: runPickerLegacy,
  mediaLibrary: runMediaLibrary,
  mediaLibraryLegacy: runMediaLibraryLegacy,
  documentCopy: runDocumentCopy,
  documentDirect: runDocumentDirect,
};

const ORDER: Key[] = ['pickerDefault', 'pickerLegacy', 'mediaLibrary', 'mediaLibraryLegacy', 'documentCopy', 'documentDirect', 'webImage', 'webAny'];

function infoOf(key: Key): MethodInfo {
  return key === 'webImage' || key === 'webAny' ? WEB_METHODS[key] : METHODS[key];
}

function initialResults(): Record<Key, MethodResult> {
  return Object.fromEntries(ORDER.map((key) => [key, EMPTY_RESULT])) as Record<Key, MethodResult>;
}

function deviceLine(): string {
  if (Platform.OS !== 'android') return `${Platform.OS} ${String(Platform.Version)}`;
  const c = Platform.constants;
  return `Android ${c.Release} (API ${Platform.Version}) · ${c.Manufacturer} ${c.Model}`;
}

function PhotoRow({ photo }: { photo: PhotoReport }) {
  const has = photoHasLocation(photo);
  return (
    <View style={styles.photo}>
      <Text style={styles.photoName}>{photo.name}</Text>
      <Text style={styles.small} numberOfLines={2}>
        {photo.uri}
      </Text>
      <Text style={styles.body}>촬영: {photo.takenAt ?? '없음'}</Text>
      <Text style={styles.body}>기기: {photo.device ?? '없음'}</Text>
      {photo.readings.map((reading, index) => (
        <Text key={`${reading.via}-${index}`} style={[styles.body, reading.lat !== undefined ? styles.ok : styles.bad]}>
          {reading.via}: {formatLatLng(reading.lat, reading.lng)}
          {reading.error ? ` (${reading.error})` : ''}
        </Text>
      ))}
      {photo.notes.length > 0 ? <Text style={styles.small}>{photo.notes.join(' · ')}</Text> : null}
      <Text style={[styles.badge, has ? styles.ok : styles.bad]}>{has ? '위치 있음' : '위치 없음'}</Text>
    </View>
  );
}

function ResultView({ result }: { result: MethodResult }) {
  const withLocation = result.photos.filter(photoHasLocation).length;
  return (
    <View>
      <Text style={styles.status}>
        상태: {statusText(result)}
        {result.photos.length > 0 ? ` · 위치 있음 ${withLocation}/${result.photos.length}` : ''}
      </Text>
      {result.error ? <Text style={[styles.body, styles.bad]}>오류: {result.error}</Text> : null}
      {result.notes.map((note, index) => (
        <Text key={`${note}-${index}`} style={styles.small}>
          {note}
        </Text>
      ))}
      {result.status === 'done' && result.photos.length === 0 ? <Text style={styles.body}>가져온 사진이 없어요.</Text> : null}
      {result.photos.map((photo, index) => (
        <PhotoRow key={`${photo.uri}-${index}`} photo={photo} />
      ))}
    </View>
  );
}

export default function App() {
  const [results, setResults] = useState<Record<Key, MethodResult>>(initialResults);
  const [mediaLocation, setMediaLocation] = useState('확인 중');
  const [copied, setCopied] = useState('');
  const [showWeb, setShowWeb] = useState(false);
  const closeWeb = useCallback(() => setShowWeb(false), []);

  const refreshPermission = useCallback(() => {
    void checkMediaLocationPermission().then(setMediaLocation);
  }, []);

  useEffect(refreshPermission, [refreshPermission]);

  const run = async (key: NativeKey) => {
    setResults((prev) => ({ ...prev, [key]: { status: 'running', photos: [], notes: [] } }));
    let next: MethodResult;
    try {
      next = await RUNNERS[key]();
    } catch (error) {
      next = { status: 'error', photos: [], notes: [], error: error instanceof Error ? error.message : String(error) };
    }
    setResults((prev) => ({ ...prev, [key]: next }));
    refreshPermission();
  };

  const onWebResult = useCallback((kind: WebViewKind, update: (prev: MethodResult) => MethodResult) => {
    const key: Key = kind === 'image' ? 'webImage' : 'webAny';
    setResults((prev) => ({ ...prev, [key]: update(prev[key]) }));
  }, []);

  const copy = async () => {
    const text = buildSummary(
      [`기기: ${deviceLine()}`, `사진 위치 권한(ACCESS_MEDIA_LOCATION): ${mediaLocation}`],
      ORDER.map((key) => ({ info: infoOf(key), result: results[key] })),
    );
    await Clipboard.setStringAsync(text);
    setCopied(`복사했어요 (${text.length}자)`);
  };

  if (showWeb) {
    return (
      <View style={styles.root}>
        <TripDiaryWeb onClose={closeWeb} />
        <StatusBar style="dark" />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>사진 위치 실험</Text>
        <Text style={styles.body}>실험용 빌드예요. 고른 사진 정보는 이 화면에만 보이고 어디에도 보내지 않아요.</Text>
        <Text style={styles.small}>기기: {deviceLine()}</Text>
        <Text style={styles.small}>사진 위치 권한(ACCESS_MEDIA_LOCATION): {mediaLocation}</Text>
        <Text style={styles.small}>
          3번을 실행해 사진 위치 권한을 허용하면 다른 방법 결과도 달라질 수 있어요. 권한 전·후로 한 번씩 해 보세요.
        </Text>
        <Pressable style={styles.copy} onPress={() => void copy()} accessibilityRole="button">
          <Text style={styles.copyText}>결과 복사</Text>
        </Pressable>
        {copied ? <Text style={styles.small}>{copied}</Text> : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>6. TripDiary 웹 (WebView)</Text>
          <Text style={styles.small}>
            운영 웹({TRIPDIARY_URL})을 앱 안 WebView로 전체 화면에 띄워요. 웹에서 사진을 올려 위치가 남는지 볼 수 있어요. 데이터는 휴대폰 브라우저와 따로 저장돼요.
          </Text>
          <Pressable style={styles.button} onPress={() => setShowWeb(true)} accessibilityRole="button">
            <Text style={styles.buttonText}>TripDiary 열기</Text>
          </Pressable>
        </View>

        {ORDER.filter((key): key is NativeKey => key !== 'webImage' && key !== 'webAny').map((key) => {
          const info = METHODS[key];
          const result = results[key];
          return (
            <View key={key} style={styles.card}>
              <Text style={styles.cardTitle}>{info.title}</Text>
              <Text style={styles.small}>{info.description}</Text>
              <Pressable
                style={[styles.button, result.status === 'running' && styles.buttonDisabled]}
                disabled={result.status === 'running'}
                onPress={() => void run(key)}
                accessibilityRole="button"
              >
                <Text style={styles.buttonText}>{result.status === 'running' ? '실행 중…' : '실행'}</Text>
              </Pressable>
              <ResultView result={result} />
            </View>
          );
        })}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>5. WebView 파일 입력</Text>
          <Text style={styles.small}>{WEB_METHODS.webImage.description}</Text>
          <Text style={styles.small}>{WEB_METHODS.webAny.description}</Text>
          <WebViewLab onResult={onWebResult} />
          <Text style={styles.cardTitle}>{WEB_METHODS.webImage.title}</Text>
          <ResultView result={results.webImage} />
          <Text style={styles.cardTitle}>{WEB_METHODS.webAny.title}</Text>
          <ResultView result={results.webAny} />
        </View>
      </ScrollView>
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff', paddingTop: RNStatusBar.currentHeight ?? 44 },
  scroll: { padding: 16, paddingBottom: 64, gap: 8 },
  title: { fontSize: 22, fontWeight: '700', color: '#111' },
  body: { fontSize: 14, color: '#222' },
  small: { fontSize: 12, color: '#555' },
  status: { fontSize: 14, fontWeight: '600', color: '#111', marginTop: 8 },
  card: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 12, gap: 6, marginTop: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#111', marginTop: 4 },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  copy: { backgroundColor: '#111', borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  copyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  photo: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ccc', paddingTop: 8, marginTop: 8, gap: 2 },
  photoName: { fontSize: 14, fontWeight: '600', color: '#111' },
  badge: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  ok: { color: '#1a7f37' },
  bad: { color: '#b42318' },
});
