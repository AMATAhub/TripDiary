/**
 * 앱의 시작 껍데기(사진 실험 빌드의 src/lab/Boot.tsx를 옮겨 왔어요).
 * 화면 코드를 불러오다 오류가 나거나, 실행 중 치명적인 JS 오류가 나도 앱을 바로 닫지 않고
 * "앱을 시작하지 못했어요" 화면을 보여요(릴리스 빌드에는 빨간 오류 화면이 없어서 그냥 꺼지기 때문).
 * [자세히]로 오류 내용을 펼치고, [다시 시작]으로 같은 번들을 다시 불러와요.
 * 이 파일은 react-native와 expo 말고는 무거운 모듈을 미리 불러오지 않아요(App은 require로 감싸서 불러요).
 */
import { reloadAppAsync } from 'expo';
import { Component, type ComponentType, type ReactNode, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { copy } from './copy';
import { Button } from './Button';
import { usePalette } from './theme';

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = {
  getGlobalHandler: () => GlobalHandler;
  setGlobalHandler: (handler: GlobalHandler) => void;
};

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n\n${error.stack ?? ''}`;
  return String(error);
}

let reportFatal: ((text: string) => void) | null = null;
let pendingFatal: string | null = null;

const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
if (errorUtils) {
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    // 로그(logcat·Xcode)에 남겨요
    console.error(error);
    // 치명적이지 않은 오류는 원래 처리(기록)로 넘겨요
    if (!isFatal) {
      previous(error, isFatal);
      return;
    }
    // 개발 중에는 원래 처리(빨간 오류 화면)도 같이 보여요. 릴리스에서는 원래 처리가 앱을 닫아서 부르지 않아요.
    if (__DEV__) previous(error, isFatal);
    const text = describe(error);
    if (reportFatal) reportFatal(text);
    else pendingFatal = text;
  });
}

function restart() {
  reloadAppAsync('boot error restart').catch(() => {
    /* 다시 불러오지 못하면 사용자가 앱을 껐다 켜면 돼요 */
  });
}

function StartError({ detail }: { detail: string }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  return (
    <ScrollView style={{ backgroundColor: palette.background }} contentContainerStyle={styles.box}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {copy.boot.title}
      </Text>
      <View style={styles.actions}>
        <Button label={copy.boot.restart} onPress={restart} palette={palette} />
        <Button label={copy.boot.details} onPress={() => setOpen((value) => !value)} palette={palette} kind="secondary" />
      </View>
      {open ? (
        <Text selectable style={[styles.detail, { color: palette.muted, borderColor: palette.border }]}>
          {detail}
        </Text>
      ) : null}
    </ScrollView>
  );
}

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: describe(error) };
  }
  render() {
    if (this.state.error) return <StartError detail={this.state.error} />;
    return this.props.children;
  }
}

function Boot() {
  const [fatal, setFatal] = useState<string | null>(pendingFatal);
  const [loaded] = useState<{ App?: ComponentType; error?: string }>(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return { App: (require('../App') as { default: ComponentType }).default };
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
  if (fatal) return <StartError detail={fatal} />;
  if (loaded.error || !loaded.App) return <StartError detail={loaded.error ?? 'unknown error'} />;
  const App = loaded.App;
  return (
    <Boundary>
      <App />
    </Boundary>
  );
}

export default function BootRoot() {
  const palette = usePalette();
  return (
    <View style={{ flex: 1, backgroundColor: palette.background }}>
      <Boot />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: 24, paddingTop: 72, gap: 16 },
  title: { fontSize: 21, fontWeight: '700', lineHeight: 28 },
  actions: { gap: 10 },
  detail: { fontSize: 12, lineHeight: 18, borderWidth: 1, borderRadius: 12, padding: 12 },
});
