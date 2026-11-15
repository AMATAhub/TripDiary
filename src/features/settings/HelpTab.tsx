import { ChevronDown } from 'lucide-react';
import { Card, CardHead, Icon } from '@/ui';
import pkg from '../../../package.json';
import styles from './settings.module.css';

const FAQ: readonly { q: string; a: string }[] = [
  {
    q: '내 기록은 어디에 저장돼요?',
    a: '지금 쓰고 있는 이 기기의 브라우저 안에만 저장돼요. 서버로 보내지 않아요. 브라우저 데이터를 지우거나 다른 기기로 옮기면 기록이 보이지 않을 수 있어서, 가끔 ‘계정·보안’에서 기록을 내려받아 두면 안심이에요.',
  },
  {
    q: '사진은 어떻게 분석해요?',
    a: '사진의 촬영 시각과 위치로 알맞은 일정을 찾는 일은 전부 이 기기 안에서 해요. 사진 자체나 위치 정보를 어디로도 보내지 않아요.',
  },
  {
    q: '일정을 공유하면 무엇이 공개돼요?',
    a: '내가 고른 날짜와 장소의 이름·분류·머무는 시간·짧은 메모만 공개돼요. 숙소, 예산, 동행자 이름, 사진, 방문 기록은 공개하지 않아요. 공유는 언제든 멈출 수 있어요.',
  },
  {
    q: '기록을 어떻게 백업하고 옮겨요?',
    a: '‘계정·보안’ 탭의 기록 내려받기는 여행 기록만 JSON 파일로 만들어요. 사진 파일은 들어가지 않아요. 다이어리 사진까지 보관하려면 사진까지 함께 내려받기로 ZIP 파일을 받아 두세요. 다른 기기에서는 같은 탭의 기록 가져오기로 JSON이나 ZIP을 불러와요. 가져와도 기존 여행은 덮어쓰지 않아요.',
  },
  {
    q: '알림은 언제 와요?',
    a: '웹에서는 앱을 열었을 때 상단의 종 버튼(알림 화면)에서 확인해요. 받을 알림은 설정 › 알림 설정에서 골라요. 앱을 닫아 둔 동안 기기로 보내는 알림은 아직 없어요.',
  },
];

const PRIVACY: readonly string[] = [
  '이름과 프로필 사진, 여행 기록은 이 기기의 브라우저 저장소에만 있어요.',
  '위치는 ‘내 위치’ 버튼을 누른 순간에만 읽고, 저장하지 않아요.',
  '로그인과 클라우드 동기화는 직접 켠 경우에만 쓰여요. 기본은 꺼짐이에요.',
  '광고나 추적용 도구를 쓰지 않아요.',
  '‘설정 > 프로필 > 빈 여행장으로 초기화’로 이 기기의 기록을 모두 지울 수 있어요.',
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
        <Card labelledBy="help-privacy">
          <CardHead title="개인정보 처리 요약" id="help-privacy" />
          <ul className={styles.dialogList}>
            {PRIVACY.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>
        <Card labelledBy="help-about">
          <CardHead title="버전과 출처" id="help-about" />
          <div className={styles.stack}>
            <p className={styles.desc}>TripDiary 버전 {pkg.version}</p>
            <p className={styles.desc}>
              <strong>지도 자료</strong> · 세계지도: Natural Earth (퍼블릭 도메인, world-atlas 패키지). 지도 데이터 © OpenStreetMap 기여자 (ODbL).
            </p>
            <p className={styles.desc}>
              <strong>글꼴</strong> · Pretendard, Gaegu. 두 글꼴 모두 SIL Open Font License 1.1이에요. 라이선스 전문은 저장소의 docs/licenses 폴더에 있어요.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
