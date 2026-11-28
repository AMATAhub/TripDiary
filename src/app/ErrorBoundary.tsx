import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Note } from '@/ui';

interface Props {
  children: ReactNode;
  /** 카드 단위 경계면 짧은 문구를 넘겨요. 없으면 화면 단위 안내를 보여 줘요. */
  label?: string;
  resetKey?: string;
  /** 오류를 지우고 다시 그리기 직전에 불러요 (받지 못한 화면 코드를 다시 받게 할 때). */
  onReset?: () => void;
}

interface State {
  error: Error | null;
}

/** 한 부분이 실패해도 나머지 화면은 그대로 쓸 수 있게 막아 줘요. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('[ErrorBoundary]', this.props.label ?? 'screen', error, info.componentStack);
  }

  override componentDidUpdate(previous: Props): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.reset();
  }

  private reset(): void {
    this.props.onReset?.();
    this.setState({ error: null });
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ display: 'grid', gap: 10, padding: 12, alignContent: 'center', height: '100%' }}>
        <Note tone="error">{this.props.label ? `${this.props.label} 불러오지 못했어요.` : '이 화면을 불러오지 못했어요.'} 저장한 여행 기록은 그대로예요.</Note>
        <div>
          <Button size="sm" onClick={() => this.reset()}>
            다시 시도
          </Button>
        </div>
      </div>
    );
  }
}
