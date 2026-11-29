/**
 * 실험 빌드 전용: TripDiary 운영 웹을 앱 안 WebView로 전체 화면에 띄워요.
 * 웹의 사진 올리기가 앱 WebView 안에서도 위치 정보를 지키는지 보는 용도예요(mobile/LAB.md).
 * 연결 메시지(bridge)는 없어요. 웹은 앱 밖 브라우저와 똑같이 동작해요.
 */
import { type ComponentType, type Ref, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';

type WebViewHandle = { goBack: () => void; reload: () => void };
// react-native-webview의 클래스 타입이 React 19 타입과 ref를 같이 쓸 때 맞지 않아서, 쓰는 함수만 적은 타입으로 감싸요.
const RNWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

export const TRIPDIARY_URL = 'https://tripdiary-ashy.vercel.app';

type Props = {
  onClose: () => void;
};

export function TripDiaryWeb({ onClose }: Props) {
  const webview = useRef<WebViewHandle>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [error, setError] = useState('');

  // Android 뒤로 가기: 웹 안에서 먼저 뒤로 가고, 더 갈 곳이 없으면 실험 화면으로 돌아가요.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) {
        webview.current?.goBack();
      } else {
        onClose();
      }
      return true;
    });
    return () => sub.remove();
  }, [canGoBack, onClose]);

  return (
    <View style={styles.root}>
      <View style={styles.bar}>
        <Pressable style={styles.barButton} onPress={onClose} accessibilityRole="button">
          <Text style={styles.barButtonText}>← 실험 화면</Text>
        </Pressable>
        <Text style={styles.barTitle} numberOfLines={1}>
          TripDiary (운영 웹)
        </Text>
        <Pressable style={styles.barButton} onPress={() => webview.current?.reload()} accessibilityRole="button">
          <Text style={styles.barButtonText}>새로고침</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>불러오지 못했어요: {error}</Text> : null}
      <RNWebView
        ref={webview}
        source={{ uri: TRIPDIARY_URL }}
        style={styles.webview}
        onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
        onLoadStart={() => setError('')}
        onError={(event) => setError(event.nativeEvent.description)}
        domStorageEnabled
        javaScriptEnabled
        allowsBackForwardNavigationGestures
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ccc' },
  barTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: '#111', textAlign: 'center' },
  barButton: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#f0f0f0' },
  barButtonText: { fontSize: 14, color: '#111' },
  error: { padding: 8, fontSize: 13, color: '#b42318' },
  webview: { flex: 1 },
});
