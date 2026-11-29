/** WebView 위를 덮는 로딩·오프라인·오류 화면 */
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { copy } from './copy';
import { Button } from './Button';
import type { Palette } from './theme';

export type ShellStatus = 'loading' | 'offline' | 'error';

type Props = {
  status: ShellStatus;
  palette: Palette;
  /** 운영 주소가 아니면 로딩 화면에 작게 보여 줄 host */
  previewHost?: string;
  onRetry: () => void;
};

export function StatusScreen({ status, palette, previewHost, onRetry }: Props) {
  if (status === 'loading') {
    return (
      <View style={[styles.cover, { backgroundColor: palette.background }]} accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={palette.text} accessibilityElementsHidden importantForAccessibility="no" />
        <Text style={[styles.title, { color: palette.text }]}>{copy.loading.title}</Text>
        {previewHost ? <Text style={[styles.small, { color: palette.muted }]}>{copy.loading.previewHost(previewHost)}</Text> : null}
      </View>
    );
  }
  const text = status === 'offline' ? copy.offline : copy.error;
  return (
    <View style={[styles.cover, { backgroundColor: palette.background }]} accessibilityLiveRegion="assertive">
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {text.title}
      </Text>
      <Text style={[styles.body, { color: palette.muted }]}>{text.body}</Text>
      <View style={styles.action}>
        <Button label={text.retry} onPress={onRetry} palette={palette} />
      </View>
      {previewHost ? <Text style={[styles.small, { color: palette.muted }]}>{copy.loading.previewHost(previewHost)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
  },
  title: { fontSize: 19, fontWeight: '700', textAlign: 'center', lineHeight: 26 },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  action: { marginTop: 8, alignSelf: 'center', maxWidth: 360, width: '100%' },
  small: { fontSize: 13, textAlign: 'center', marginTop: 4 },
});
