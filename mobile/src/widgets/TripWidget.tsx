/**
 * 홈 화면 위젯 화면 (iOS, small·medium). expo-widgets가 `'widget'` 표시가 붙은 함수 본문을 글자로 옮겨
 * 위젯 확장 안에서 실행해요. 그래서 함수 안에서는 바깥 변수·함수·import 값을 쓰지 않고,
 * @expo/ui/swift-ui의 화면 조각과 꾸밈(modifiers)만 써요(위젯 실행기가 전역으로 넣어 줘요).
 *
 * 무엇을 보일지는 웹 src/domain/widget.ts가 정해서 보내요(시각별 시간표). 이 화면은 받은 props를 그리기만 해요.
 * - trip: N일 차 · 지금/다음 일정
 * - countdown: D-n · 첫날 첫 일정
 * - memory: 다녀온 여행 사진 한 장과 메모
 * 일정·장소 이름, 사진, 사진 설명, 메모는 privacySensitive예요(기기가 잠겨 있으면 잠금 화면·StandBy에서 가려져요).
 * - empty: 공유 일정 둘러보기 안내
 * 위젯을 누르면 props.url(`<scheme>://widget?path=…`)로 앱이 열려요(useWidgetLinks.ts).
 * 색은 웹 토큰 src/ui/tokens.css의 --solid-card·--ink·--muted·--pink-ink(라이트·다크)와 같아요.
 * 위젯 함수는 바깥 값을 못 읽어서 직접 적었고, tests/unit/platform/widgetContract.test.ts가 토큰과 같은지 확인해요.
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  privacySensitive,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';

import type { WidgetProps } from '../widgetBridge';

export const TRIP_WIDGET_NAME = 'TripWidget';

export function TripWidgetLayout(props: WidgetProps, environment: WidgetEnvironment) {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const small = environment.widgetFamily === 'systemSmall';
  const surface = dark ? '#1c2e3a' : '#eef4f9';
  const ink = dark ? '#f1f6fa' : '#182838';
  const muted = dark ? '#b3c3cd' : '#485963';
  const accent = dark ? '#fad0f1' : '#7d2f67';
  const root = [containerBackground(surface, 'widget'), widgetURL(props.url)];

  const badge = (size: number) => (
    <Text modifiers={[font({ size, weight: 'bold', design: 'rounded' }), foregroundStyle(accent), lineLimit(1)]}>{props.badge}</Text>
  );
  const dateLine = props.dateLabel ? (
    <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{props.dateLabel}</Text>
  ) : null;
  const title = (lines: number) => (
    <Text modifiers={[font({ size: small ? 15 : 16, weight: 'semibold' }), foregroundStyle(ink), lineLimit(lines)]}>{props.title}</Text>
  );
  const placeLine =
    props.place && !small ? <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{props.place}</Text> : null;
  const message = (lines: number) =>
    props.message ? <Text modifiers={[font({ size: 13 }), foregroundStyle(muted), lineLimit(lines)]}>{props.message}</Text> : null;
  const slot = (label: string, value: { time: string; name: string }) => (
    <VStack alignment="leading" spacing={1}>
      <HStack spacing={4}>
        <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle(accent)]}>{label}</Text>
        <Text modifiers={[font({ size: 11 }), monospacedDigit(), foregroundStyle(muted), lineLimit(1)]}>{value.time}</Text>
      </HStack>
      <Text modifiers={[font({ size: small ? 13 : 14, weight: 'semibold' }), foregroundStyle(ink), lineLimit(1), privacySensitive()]}>{value.name}</Text>
    </VStack>
  );
  const header = (
    <HStack spacing={6}>
      {badge(13)}
      <Spacer />
      {small ? null : dateLine}
    </HStack>
  );

  if (props.kind === 'trip') {
    return (
      <VStack alignment="leading" spacing={small ? 5 : 6} modifiers={root}>
        {header}
        {title(1)}
        {props.now ? slot('지금', props.now) : null}
        {props.next ? slot(props.now ? '다음' : '곧', props.next) : null}
        {props.now || props.next ? null : message(2)}
        <Spacer />
      </VStack>
    );
  }

  if (props.kind === 'countdown') {
    return (
      <VStack alignment="leading" spacing={small ? 4 : 5} modifiers={root}>
        <HStack spacing={6}>
          {badge(small ? 26 : 28)}
          <Spacer />
        </HStack>
        {title(small ? 2 : 1)}
        {dateLine}
        {placeLine}
        <Spacer />
        {props.next ? slot('첫 일정', props.next) : message(2)}
      </VStack>
    );
  }

  if (props.kind === 'memory') {
    const photo = props.photoUri ? (
      <Image
        uiImage={props.photoUri}
        modifiers={[
          resizable(),
          aspectRatio({ contentMode: 'fill' }),
          small ? frame({ minWidth: 0, maxWidth: 400, minHeight: 64, maxHeight: 64 }) : frame({ width: 112, height: 112 }),
          clipShape('roundedRectangle', 12),
          privacySensitive(),
        ]}
      />
    ) : null;
    const photoLabel = props.photoLabel ? (
      <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1), privacySensitive()]}>{props.photoLabel}</Text>
    ) : null;
    const caption = props.caption ? (
      <Text modifiers={[font({ size: 13 }), foregroundStyle(ink), lineLimit(small ? 1 : 3), privacySensitive()]}>{props.caption}</Text>
    ) : null;
    if (small) {
      return (
        <VStack alignment="leading" spacing={4} modifiers={root}>
          {photo ?? header}
          {title(1)}
          {photo ? photoLabel : null}
          {caption ?? message(photo ? 1 : 3)}
          <Spacer />
        </VStack>
      );
    }
    return (
      <HStack spacing={12} modifiers={root}>
        {photo}
        <VStack alignment="leading" spacing={4}>
          {header}
          {title(1)}
          {photoLabel}
          {caption ?? message(3)}
          <Spacer />
        </VStack>
      </HStack>
    );
  }

  return (
    <VStack alignment="leading" spacing={small ? 4 : 6} modifiers={root}>
      {header}
      {title(2)}
      <Spacer />
      {message(3)}
    </VStack>
  );
}
