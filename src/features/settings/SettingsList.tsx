import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Bell, Camera, ChevronRight, CircleHelp, Crosshair, Database, Download, MapPin, Palette, PenLine, Sun, Type, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePreferences } from '@/data/hooks';
import { useAuth } from '@/data/supabase/auth';
import type { PermissionState } from '@/domain/types';
import { DEFAULT_DISPLAY_FONT } from '@/app/fonts';
import { DEFAULT_TEXT_SIZE, TEXT_SIZE_OPTIONS } from '@/app/textSize';
import { themeOption, useThemeChoice } from '@/features/profile/theme';
import { Icon, cx } from '@/ui';
import { FONT_NAMES } from './DisplayFontPicker';
import styles from './settings.module.css';

/** 목록 줄의 상태 알약: 짧은 글자로 상태를 말해요(색만으로 구분하지 않아요) */
const PERMISSION_SHORT: Record<PermissionState, string> = {
  granted: '허용',
  denied: '거절',
  unknown: '묻기 전',
  unsupported: '지원 안 함',
};

interface Item {
  to: string;
  icon: LucideIcon;
  title: string;
  desc: string;
  /** 오른쪽 작은 알약 */
  pill?: string;
  pink?: boolean;
  /** 알약 대신 오른쪽 미리보기(서체) */
  preview?: ReactNode;
}

function Group({ id, title, items }: { id: string; title: string; items: readonly Item[] }) {
  return (
    <section aria-labelledby={id} className={styles.listGroup}>
      <h2 className={styles.listGroupTitle} id={id}>
        {title}
      </h2>
      <ul className={styles.listCard}>
        {items.map((item) => (
          <li key={item.title}>
            <Link to={item.to} className={styles.listRow}>
              <Icon icon={item.icon} size={20} />
              <span className={styles.listText}>
                <span className={styles.listTitle}>{item.title}</span>
                <span className={styles.listDesc}>{item.desc}</span>
              </span>
              {item.preview ?? (item.pill ? <span className={cx(styles.listPill, item.pink && styles.listPillPink)}>{item.pill}</span> : null)}
              <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className={styles.listChevron} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const tab = (value: string) => `/settings?tab=${value}`;

/**
 * (새 디자인, 플래그 settings.list) 폰·태블릿 설정 첫 화면: 권한 / 화면 / 기록·계정 / 더 보기 묶음 목록.
 * 줄을 누르면 그 내용이 있는 설정 화면(?tab=)으로 가요. 넓은 화면은 왼쪽 세로 메뉴 그대로예요.
 */
export function SettingsList({ overview = false }: { /** 넓은 화면 권한 탭 아래: 권한 묶음은 위에 있으니 빼고 나란히 */ overview?: boolean }) {
  const preferences = usePreferences();
  const theme = useThemeChoice();
  const auth = useAuth();
  const signedIn = auth.status === 'signed-in';
  const { permissions, notifications, photoMatch } = preferences;
  const textSize = TEXT_SIZE_OPTIONS.find((option) => option.value === (preferences.textSize ?? DEFAULT_TEXT_SIZE))?.label ?? '보통';
  const font = FONT_NAMES[preferences.displayFont ?? DEFAULT_DISPLAY_FONT];

  return (
    <nav aria-label={overview ? '다른 설정 바로가기' : '설정 메뉴'} className={overview ? styles.overview : styles.menuList}>
      {overview ? null : <Group
        id="set-list-permissions"
        title="권한"
        items={[
          { to: tab('permissions'), icon: MapPin, title: '위치', desc: '여행 중 지금 있는 곳 보여 주기', pill: PERMISSION_SHORT[permissions.location] },
          { to: tab('permissions'), icon: Camera, title: '사진', desc: '사진으로 여행 만들기', pill: PERMISSION_SHORT[permissions.photos] },
          { to: tab('notifications'), icon: Bell, title: '알림', desc: '출발 전·여행 중 알림', pill: notifications.enabled ? '켜짐' : '꺼짐' },
        ]}
      />}
      <Group
        id="set-list-display"
        title="화면"
        items={[
          { to: tab('general'), icon: Sun, title: '테마', desc: themeOption(theme).label },
          { to: tab('general'), icon: Type, title: '글자 크기', desc: textSize },
          {
            to: tab('general'),
            icon: PenLine,
            title: '여행 이름 서체',
            desc: font,
            preview: (
              <span className={cx('display', styles.listFont)} aria-hidden="true">
                파리
              </span>
            ),
          },
        ]}
      />
      <Group
        id="set-list-account"
        title="기록·계정"
        items={[
          { to: tab('security'), icon: Download, title: '기록 백업', desc: signedIn ? '여행 기록은 클라우드에도 있어요' : '이 기기에만 저장돼요', pill: signedIn ? undefined : '백업', pink: true },
          { to: tab('security'), icon: UserRound, title: '로그인', desc: signedIn ? '로그인했어요 · 다른 기기와 맞추는 중' : '다른 기기와 맞추기' },
          // 넓은 화면은 바로 위 권한 탭에 이 칸이 있어요
          ...(overview ? [] : [{ to: tab('permissions'), icon: Crosshair, title: '사진 연결 기준', desc: `${photoMatch.distanceM}m · ${photoMatch.minutes}분` }]),
          { to: tab('general'), icon: Database, title: '데이터', desc: '위젯·샘플 여행·초기화' },
        ]}
      />
      <Group
        id="set-list-more"
        title="더 보기"
        items={[
          { to: tab('design'), icon: Palette, title: '디자인', desc: '옛·새 디자인과 새 기능 켜고 끄기' },
          { to: tab('help'), icon: CircleHelp, title: '도움말', desc: '자주 묻는 질문·출처·라이선스' },
        ]}
      />
    </nav>
  );
}
