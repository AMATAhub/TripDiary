import { useLocation } from 'react-router';
import { Card, LinkButton, Note, PageHeader } from '@/ui';
import styles from './legal.module.css';

/** 아직 정해지지 않은 내용의 표시 */
function Todo({ children = '확인 필요' }: { children?: string }) {
  return <span className={styles.todo}>{children}</span>;
}

function Draft() {
  return (
    <Note tone="warn">
      <strong>초안이에요 · 법률 검토가 필요해요.</strong> 아래 내용은 서비스를 공개하기 전에 전문가의 검토를 거쳐 확정할 자리 표시예요. 지금은 법적 효력이 있는 약관이 아니에요.
    </Note>
  );
}

function Terms() {
  return (
    <div className={styles.page}>
      <PageHeader title="이용약관" sub="TripDiary 서비스 이용약관 (초안)" />
      <Draft />
      <Card label="이용약관 내용">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="t-service">
            <h2 id="t-service">1. 서비스 내용</h2>
            <p>TripDiary는 여행 계획, 여행 중 기록, 사진 다이어리, 일정 공유를 한곳에서 할 수 있게 돕는 서비스예요. 지금은 계정과 서버 없이 이용자의 기기 안에서 동작해요.</p>
          </section>
          <section className={styles.section} aria-labelledby="t-content">
            <h2 id="t-content">2. 이용자 콘텐츠의 권리</h2>
            <ul>
              <li>이용자가 올리거나 쓴 사진, 감상, 메모 같은 콘텐츠의 권리는 이용자에게 있어요.</li>
              <li>서비스는 콘텐츠를 보관하고 보여 주는 등 서비스를 제공하는 데 필요한 범위에서만 이용 허락을 받아요. 그 밖의 목적으로는 쓰지 않아요.</li>
              <li>이용자가 공유를 멈추거나 콘텐츠를 지우면 이용 허락도 그 범위에서 끝나요. 세부 조건은 <Todo /></li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-banned">
            <h2 id="t-banned">3. 금지 행위</h2>
            <ul>
              <li>다른 사람의 권리(저작권, 초상, 개인정보)를 침해하는 콘텐츠를 올리거나 공유하는 일</li>
              <li>서비스를 비정상적으로 이용하거나 운영을 방해하는 일</li>
              <li>법령에 어긋나거나 다른 이용자에게 피해를 주는 일</li>
              <li>그 밖에 추가할 금지 행위 <Todo /></li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-liability">
            <h2 id="t-liability">4. 책임의 제한</h2>
            <p>서비스 제공자의 책임 범위와 면책 사항이 들어갈 자리예요. <Todo>법률 검토 후 작성</Todo></p>
          </section>
          <section className={styles.section} aria-labelledby="t-contact">
            <h2 id="t-contact">5. 문의</h2>
            <p>문의 경로: <Todo /></p>
          </section>
        </div>
      </Card>
      <div className={styles.links}>
        <LinkButton to="/privacy" size="sm">개인정보 처리방침</LinkButton>
        <LinkButton to="/settings?tab=help" size="sm">출처·라이선스</LinkButton>
      </div>
    </div>
  );
}

function Privacy() {
  return (
    <div className={styles.page}>
      <PageHeader title="개인정보 처리방침" sub="TripDiary 개인정보 처리방침 (초안)" />
      <Draft />
      <Card label="개인정보 처리방침 내용">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="p-device">
            <h2 id="p-device">1. 이 기기에 저장되는 정보</h2>
            <ul>
              <li>IndexedDB: 여행, 일정, 장소, 다이어리 글, 사진, 프로필(이름·사진), 설정 값.</li>
              <li>localStorage: 화면 보기 방식, 서체·배경 같은 화면 설정, 쓰던 글 임시 저장, 신고 기록 같은 작은 값.</li>
              <li>sessionStorage: 이번 방문에만 쓰는 값(화면 테마 선택, 화면 새로고침 표시 등). 탭을 닫으면 사라져요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-server">
            <h2 id="p-server">2. 서버로 수집하는 정보</h2>
            <p>지금은 서버 수집이 없어요. 계정과 서버가 없고, 광고나 추적용 도구도 쓰지 않아요. 로그인·클라우드 동기화·공유 기능이 생기면 수집 항목, 목적, 보관 기간을 이 문서에 먼저 적어요. <Todo>확정 필요</Todo></p>
          </section>
          <section className={styles.section} aria-labelledby="p-exif">
            <h2 id="p-exif">3. 사진 정보(EXIF) 처리</h2>
            <ul>
              <li>사진을 일정에 연결하기 위해 촬영 시각, 위치(GPS, 있을 때만), 기기 이름(카메라·휴대폰 기종)을 이 기기 안에서 읽어요. 읽은 값을 밖으로 보내지 않아요.</li>
              <li>파일 수정일이나 기기의 현재 위치는 쓰지 않아요.</li>
              <li>카메라 확인하기로 고른 사진 1장은 시간·위치 기록 여부만 보고 저장하지 않아요.</li>
              <li>일정을 공유할 때 사진과 위치 정보는 공개하지 않아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-rights">
            <h2 id="p-rights">4. 이용자의 선택</h2>
            <p>설정 › 계정·보안에서 기록을 내려받거나, 이 기기의 기록을 모두 지울 수 있어요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-contact">
            <h2 id="p-contact">5. 문의</h2>
            <p>개인정보 관련 문의 경로: <Todo /></p>
          </section>
        </div>
      </Card>
      <div className={styles.links}>
        <LinkButton to="/terms" size="sm">이용약관</LinkButton>
        <LinkButton to="/settings?tab=help" size="sm">출처·라이선스</LinkButton>
      </div>
    </div>
  );
}

/** /terms · /privacy — 법률 검토 전 초안 화면 */
export default function LegalPage() {
  return useLocation().pathname.replace(/\/+$/, '') === '/privacy' ? <Privacy /> : <Terms />;
}
