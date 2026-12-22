import { Link } from 'react-router';
import { ChevronDown, Sparkles } from 'lucide-react';
import { isCloudConfigured } from '@/data/supabase/config';
import { inNativeWebView } from '@/platform/native/bridge';
import { VERSION_COPY } from '@/features/auth/copy';
import { Button, Card, CardHead, Icon } from '@/ui';
import { requestTutorial } from '@/features/tutorial/tutorialState';
import { SamplePhotoCredits } from './SamplePhotoCredits';
import pkg from '../../../package.json';
import styles from './settings.module.css';

/** 이 버전에서 쓸 수 있는 기능과 저장 위치 (로그인·설정·지원 화면과 같은 기준) */
function storageAnswer(cloud: boolean): string {
  const keep = inNativeWebView() ? '' : ' 가끔 ‘계정·보안’에서 기록을 내려받아 두면 안심이에요.';
  return cloud
    ? `${VERSION_COPY.cloud} 로그인하면 여행 기록이 클라우드에도 올라가고, 새로 넣는 여행 사진도 줄여서 내 계정에 저장해요.${keep}`
    : `${VERSION_COPY.local} 기록은 이 기기의 브라우저 안에만 저장되고 서버로 보내지 않아요. 브라우저 데이터를 지우거나 다른 기기로 옮기면 기록이 보이지 않을 수 있어요.${keep}`;
}

const FAQ: readonly { q: string; a: string }[] = [
  { q: '내 기록은 어디에 저장돼요?', a: storageAnswer(isCloudConfigured()) },
  { q: '사진은 어떻게 분석해요?', a: '사진의 촬영 시각·위치(GPS)·기기 이름(카메라·휴대폰 기종)을 읽어 알맞은 일정을 찾는 일은 전부 이 기기 안에서 해요. 기기 이름은 여러 기기로 찍은 사진의 시각을 맞추는 데만 써요. ' + (isCloudConfigured() ? '로그인했으면 줄인 사진과 사진 정보를 내 계정에 저장해 다른 기기에서도 보여요. 나만 볼 수 있어요.' : '사진 자체나 위치 정보를 어디로도 보내지 않아요.') },
  { q: '일정을 공유하면 무엇이 공개돼요?', a: '내가 고른 날짜와 장소의 이름·분류·머무는 시간·짧은 메모만 공개돼요. 숙소, 예산, 동행자 이름, 사진, 방문 기록은 공개하지 않아요. 공유는 언제든 멈출 수 있어요.' },
  { q: '기록을 어떻게 백업하고 옮겨요?', a: '‘계정·보안’ 탭의 기록 내려받기는 여행 기록만 JSON 파일로 만들어요. 사진 파일은 들어가지 않아요. 다이어리 사진까지 보관하려면 사진까지 함께 내려받기로 ZIP 파일을 받아 두세요. 다른 기기에서는 같은 탭의 기록 가져오기로 JSON이나 ZIP을 불러와요. 가져와도 기존 여행은 덮어쓰지 않아요. 내려받기는 웹 브라우저에서만 돼요. 앱에서는 아직 백업 파일을 저장할 수 없어요.' },
  { q: '알림은 언제 와요?', a: '웹에서는 앱을 열었을 때 상단 프로필 버튼 메뉴의 맨 위 ‘알림’에서 확인해요. 받을 알림은 설정 › 알림 설정에서 골라요. 앱을 닫아 둔 동안 기기로 보내는 알림은 아직 없어요.' },
];

const PRIVACY: readonly string[] = [
  isCloudConfigured()
    ? '로그인하지 않으면 이름과 프로필 사진, 여행 기록은 이 기기의 브라우저 저장소에만 있어요. 로그인하면 여행 기록과 프로필 이름·사진 1장을 내 계정에도 저장하고, 새로 넣는 여행 사진은 줄여서 저장해요.'
    : '이름과 프로필 사진, 여행 기록은 이 기기의 브라우저 저장소에만 있어요.',
  '위치는 ‘내 위치’ 버튼을 누른 순간에만 읽고, 저장하지 않아요.',
  isCloudConfigured() ? '클라우드 동기화는 로그인했을 때만 쓰여요. 로그인하면 저절로 켜지고, 설정에서 이 기기만 끌 수 있어요.' : '이 버전은 서버와 동기화하지 않아요.',
  '광고나 추적용 도구를 쓰지 않아요.',
];

const CREDITS: readonly { name: string; license: string; note: string }[] = [
  { name: 'Pretendard', license: 'SIL Open Font License 1.1', note: '본문 글꼴이에요.' },
  { name: 'Gamja Flower', license: 'SIL Open Font License 1.1', note: '고유명사에 쓰는 손글씨 글꼴이에요.' },
  { name: 'Twemoji Country Flags (Twemoji)', license: 'CC BY 4.0 · MIT', note: '국기 이모지를 모든 기기에서 같게 보여 주는 글꼴이에요. 그림은 Twemoji(Twitter), 묶음은 country-flag-emoji-polyfill(TalkJS)이에요.' },
  { name: 'Natural Earth · world-atlas', license: '퍼블릭 도메인 · ISC', note: '세계지도 데이터예요.' },
  { name: 'OpenStreetMap', license: 'ODbL 1.0', note: '지도 타일과 데이터 © OpenStreetMap 기여자.' },
  { name: '배경 사진', license: 'Pexels License 등', note: '사진마다 작가와 출처를 저장소의 docs/licenses/background-photos.txt에 적어 뒀어요.' },
  { name: 'Leaflet', license: 'BSD-2-Clause', note: '지도 화면이에요.' },
  { name: 'd3-geo · topojson-client · idb · lucide-react', license: 'ISC', note: '지도 투영, 지도 데이터 읽기, 기기 저장소, 아이콘이에요.' },
  { name: 'React · React DOM · React Router · Zod · exifr · Supabase JS', license: 'MIT', note: '화면, 경로, 데이터 검증, 사진 정보 읽기, 클라우드 연결 라이브러리예요.' },
];

export function HelpTab() {
  return (
    <>
      <Card labelledBy="help-faq">
        <CardHead title="자주 묻는 질문" id="help-faq" />
        <div>
          {FAQ.map((item) => (
            <details key={item.q} className={styles.faq}>
              <summary>
                {item.q}
                <Icon icon={ChevronDown} size={16} />
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </Card>
      <div className={styles.stack}>
        <Card labelledBy="help-tutorial">
          <CardHead title="앱 사용법" id="help-tutorial" />
          <div className={styles.stack}>
            <p className={styles.desc}>여행 만들기부터 사진 다이어리까지 네 단계로 다시 볼 수 있어요.</p>
            <div>
              <Button icon={Sparkles} onClick={requestTutorial}>
                앱 사용법 다시 보기
              </Button>
            </div>
          </div>
        </Card>
        <Card labelledBy="help-privacy">
          <CardHead title="개인정보 처리 요약" id="help-privacy" />
          <ul className={styles.dialogList}>
            {PRIVACY.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>
              ‘설정 › 화면·데이터 › 빈 여행장으로 초기화’로 이 기기의 기록을 모두 지울 수 있어요. <Link to="/settings?tab=general">화면·데이터 열기</Link>
            </li>
          </ul>
        </Card>
        <Card labelledBy="help-about">
          <CardHead title="버전과 출처" id="help-about" />
          <div className={styles.stack}>
            <p className={styles.desc}>TripDiary 버전 {pkg.version}</p>
            <p className={styles.desc}>© 2026 AMATAcop. All rights reserved.</p>
            <p className={styles.desc}>
              <Link to="/terms">이용약관</Link> · <Link to="/privacy">개인정보 처리방침</Link>
            </p>
          </div>
        </Card>
        <Card labelledBy="help-credits">
          <CardHead title="출처·라이선스" id="help-credits" />
          <ul className={styles.dialogList}>
            {CREDITS.map((item) => (
              <li key={item.name}>
                <strong>{item.name}</strong> · {item.license}. {item.note}
              </li>
            ))}
          </ul>
          <SamplePhotoCredits />
          <p className={styles.desc}>라이선스 전문과 의존성 목록은 저장소의 docs/licenses 폴더와 THIRD_PARTY_NOTICES.md에 있어요.</p>
        </Card>
      </div>
    </>
  );
}
