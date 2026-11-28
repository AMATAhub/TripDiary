/**
 * 실험 빌드의 시작 껍데기: 화면 코드를 불러오다 오류가 나거나, 실행 중 치명적인 JS 오류가 나도
 * 앱을 닫지 않고 오류 내용을 화면에 보여요(릴리스 빌드에서는 빨간 오류 화면이 없어서 바로 꺼지기 때문).
 */
import { Component, type ComponentType, type ReactNode, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

type ErrorUtilsLike = {
  getGlobalHandler: () => (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler: (handler: (error: unknown, isFatal?: boolean) => void) => void;
};

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n\n${error.stack ?? ''}`;
  return String(error);
}

let reportFatal: ((text: string) => void) | null = null;
let pendingFatal: string | null = null;

const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
if (errorUtils) {
  errorUtils.setGlobalHandler((error, isFatal) => {
    const text = `${isFatal ? '[치명적] ' : ''}${describe(error)}`;
    if (reportFatal) reportFatal(text);
    else pendingFatal = text;
  });
}

function ErrorScreen({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      const Clipboard = await import('expo-clipboard');
      await Clipboard.setStringAsync(`${title}\n${text}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.box}>
      <Text style={styles.title}>{title}</Text>
      <Text selectable style={styles.text}>{text}</Text>
      <Pressable accessibilityRole="button" onPress={() => void copy()} style={styles.button}>
        <Text style={styles.buttonText}>{copied ? '복사했어요' : '오류 내용 복사'}</Text>
      </Pressable>
    </ScrollView>
  );
}

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: describe(error) };
  }
  render() {
    if (this.state.error) return <ErrorScreen title="화면을 그리다 오류가 났어요" text={this.state.error} />;
    return this.props.children;
  }
}

export function Boot() {
  const [fatal, setFatal] = useState<string | null>(pendingFatal);
  const [loaded] = useState<{ App?: ComponentType; error?: string }>(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return { App: (require('../../App') as { default: ComponentType }).default };
    } catch (error) {
      return { error: describe(error) };
    }
  });
  useEffect(() => {
    reportFatal = setFatal;
    return () => {
      reportFatal = null;
    };
  }, []);
  if (fatal) return <ErrorScreen title="실행 중 오류가 났어요" text={fatal} />;
  if (loaded.error || !loaded.App) return <ErrorScreen title="화면 코드를 불러오지 못했어요" text={loaded.error ?? '알 수 없는 오류'} />;
  const App = loaded.App;
  return (
    <Boundary>
      <App />
    </Boundary>
  );
}

const styles = StyleSheet.create({
  box: { padding: 20, paddingTop: 56, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: '#a3201a' },
  text: { fontSize: 13, color: '#182838' },
  button: { alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, backgroundColor: '#182838' },
  buttonText: { color: '#ffffff', fontWeight: '600' },
});

export default function BootRoot() {
  return (
    <View style={{ flex: 1, backgroundColor: '#ffffff' }}>
      <Boot />
    </View>
  );
}
