/** 앱 껍데기 버튼. 터치 영역은 44pt 이상이에요. 시작 오류 화면도 쓰니 무거운 모듈을 불러오지 않아요. */
import { Pressable, StyleSheet, Text } from 'react-native';

import { TOUCH_MIN, type Palette } from './theme';

type ButtonProps = {
  label: string;
  onPress: () => void;
  palette: Palette;
  kind?: 'primary' | 'secondary';
};

export function Button({ label, onPress, palette, kind = 'primary' }: ButtonProps) {
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: palette.accent } : { borderColor: palette.border, borderWidth: 1 },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, { color: primary ? palette.onAccent : palette.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_MIN,
    paddingHorizontal: 20,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.72 },
  buttonText: { fontSize: 16, fontWeight: '700' },
});
