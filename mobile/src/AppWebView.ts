/**
 * react-native-webview의 WebView를 좁은 타입으로 다시 내보내요.
 * 라이브러리 선언은 `class WebView<P = undefined> extends Component<WebViewProps & P>`라서
 * React 19·TS 6에서는 props가 `WebViewProps & undefined` = never가 돼 tsc가 TS2769로 막아요.
 * 실제 구현은 그대로 쓰고, 껍데기가 부르는 메서드(goBack, injectJavaScript, stopLoading)만 ref 타입에 열어 둬요.
 */
import type { ComponentType, RefAttributes } from 'react';
import { WebView, type WebViewProps } from 'react-native-webview';

export type AppWebViewHandle = {
  goBack: () => void;
  injectJavaScript: (script: string) => void;
  stopLoading: () => void;
};

export const AppWebView = WebView as unknown as ComponentType<WebViewProps & RefAttributes<AppWebViewHandle>>;
