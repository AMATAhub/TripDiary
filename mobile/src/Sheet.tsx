/** 화면 아래에서 올라오는 안내 시트(사진 권한, 구글 로그인 안내) */
import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Palette } from './theme';

type SheetProps = {
  visible: boolean;
  title: string;
  body: string;
  palette: Palette;
  /** Android 뒤로 버튼이나 바깥을 눌러 닫을 때 */
  onDismiss: () => void;
  children: ReactNode;
};

/** 화면 아래에서 올라오는 안내 시트. 버튼은 children으로 받아요. */
export function Sheet({ visible, title, body, palette, onDismiss, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no" onPress={onDismiss} />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: palette.surface, paddingBottom: 20 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}
        >
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            {title}
          </Text>
          <Text style={[styles.body, { color: palette.muted }]}>{body}</Text>
          <View style={styles.actions}>{children}</View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    paddingTop: 24,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    gap: 10,
  },
  title: { fontSize: 19, fontWeight: '700', lineHeight: 26 },
  body: { fontSize: 15, lineHeight: 22 },
  actions: { marginTop: 10, gap: 10 },
});
