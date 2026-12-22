import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { BarChart3, BookOpen, ChevronRight, HardDriveDownload, Pencil } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { formatDday, formatRangeShort } from '@/domain/date';
import { headline } from '@/domain/stats';
import { tripCoverRef, tripStatus, tripToday } from '@/domain/trip';
import { inNativeWebView } from '@/platform/native/bridge';
import { Button, Card, Cover, Icon, PageHeader, StatusPill, cx } from '@/ui';
import { useSkin } from '@/parts';
import { AccountCard } from './AccountCard';
import { ProfileCard } from './ProfileCards';
import { ProfileHead } from './Head';
import styles from './profile.module.css';

/** (새 디자인) 최근 여행 두 개: 가장 최근 다녀온 여행과 다음 여행 */
function RecentTrips() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const rows = useMemo(() => {
    const live = trips.filter((trip) => !trip.archived);
    const past = live.filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
    const next = live.filter((trip) => tripStatus(trip, now) !== 'past').sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
    return [past, next].filter((trip) => trip !== undefined);
  }, [trips, now]);
  if (rows.length === 0) return null;
  return (
    <Card labelledBy="profile-recent">
      <h2 className={styles.sideTitle} id="profile-recent">
        최근 여행
      </h2>
      <ul className={styles.sideList}>
        {rows.map((trip) => {
          const status = tripStatus(trip, now);
          const pill = status === 'past' ? '다녀옴' : status === 'ongoing' ? '여행 중' : (formatDday(tripToday(trip, now), trip.startDate) ?? '예정');
          return (
            <li key={trip.id}>
              <Link to={status === 'past' ? `/diary?trip=${trip.id}` : `/plan?trip=${trip.id}`} className={styles.sideRow}>
                <Cover src={tripCoverRef(trip, photos)} seed={trip.name} variant="thumb" className={styles.sideThumb} />
                <span className={styles.sideText}>
                  <span className={styles.sideName}>{trip.name}</span>
                  <span className={styles.sideSub}>{formatRangeShort(trip.startDate, trip.endDate)}</span>
                </span>
                <StatusPill tone={status === 'past' ? 'pink' : 'lime'}>{pill}</StatusPill>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** (새 디자인) 바로가기: 내 다이어리·통계·기록 백업 */
function Shortcuts() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const numbers = useMemo(() => headline(trips, photos, now), [trips, photos, now]);
  const links = [
    { to: '/diary', icon: BookOpen, title: '내 다이어리', sub: `다녀온 여행 ${numbers.tripsDone}` },
    { to: '/stats', icon: BarChart3, title: '통계', sub: `${numbers.travelDays}일 · ${numbers.countriesVisited}나라` },
    { to: '/settings?tab=security', icon: HardDriveDownload, title: '기록 백업', sub: inNativeWebView() ? '계정·보안에서 확인' : '계정·보안에서 내려받기·가져오기' },
  ];
  return (
    <Card label="바로가기">
      <ul className={styles.sideList}>
        {links.map((link) => (
          <li key={link.to}>
            <Link to={link.to} className={styles.sideRow}>
              <span className={styles.sideIcon} aria-hidden="true">
                <Icon icon={link.icon} size={18} />
              </span>
              <span className={styles.sideText}>
                <span className={styles.sideName}>{link.title}</span>
                <span className={styles.sideSub}>{link.sub}</span>
              </span>
              <Icon icon={ChevronRight} size={16} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** 프로필: 계정(클라우드 빌드만), 사진과 이름. 화면 테마·데이터 관리는 설정 › 화면·데이터. 예전 주소 /settings?tab=profile 도 여기로 와요. */
export default function ProfilePage() {
  // 새 디자인(조각 profile.body): 이름·사진 고치기는 버튼 뒤로, 옆에 최근 여행·바로가기
  const tripi = useSkin('profile.body') === 'tripi';
  const headTripi = useSkin('profile.head') === 'tripi';
  const [editing, setEditing] = useState(false);
  if (!tripi) {
    return (
      <div className={styles.page}>
        <PageHeader title="프로필" />
        <ProfileHead />
        <AccountCard />
        <ProfileCard />
      </div>
    );
  }
  const toggle = (
    <Button size="sm" icon={Pencil} aria-expanded={editing} aria-controls="profile-edit" onClick={() => setEditing((open) => !open)} className={styles.editToggle}>
      {editing ? '이름·사진 접기' : '이름·사진 바꾸기'}
    </Button>
  );
  const edit = editing ? (
    <div id="profile-edit">
      <ProfileCard />
    </div>
  ) : null;
  return (
    <div className={cx(styles.page, styles.pageTripi)}>
      <PageHeader title="프로필" />
      <div className={styles.tripiGrid}>
        <div className={styles.tripiMain}>
          {/* 머리 조각(profile.head)이 새 디자인이면 이름 오른쪽에 버튼, 편집 칸은 이름 바로 아래. 옛 디자인이면 따로 둬요 */}
          {headTripi ? (
            <ProfileHead action={toggle}>{edit}</ProfileHead>
          ) : (
            <>
              {toggle}
              {edit}
            </>
          )}
          <AccountCard variant="tripi" />
        </div>
        <div className={styles.tripiSide}>
          <RecentTrips />
          <Shortcuts />
        </div>
      </div>
    </div>
  );
}
