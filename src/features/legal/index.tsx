import { Link, useLocation } from 'react-router';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { isCloudConfigured } from '@/data/supabase/config';
import { VERSION_COPY } from '@/features/auth/copy';
import { Card, LinkButton, PageHeader } from '@/ui';
import styles from './legal.module.css';

/** 문의 이메일 (스토어 등록정보·심사 정보와 같은 주소) */
export const SUPPORT_EMAIL = 'amatacop@gmail.com';

/** 약관·처리방침 시행일 (바꾸면 두 화면의 머리말과 끝 조항이 함께 바뀌어요) */
const EFFECTIVE_DATE = '2026년 12월 23일';

function MailLink() {
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.inline}>
      {SUPPORT_EMAIL}
    </a>
  );
}

function Terms() {
  return (
    <div className={styles.page}>
      <PageHeader title="이용약관" sub={`TripDiary 서비스 이용약관 · ${EFFECTIVE_DATE} 시행`} />
      <Card label="이용약관 내용">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="t-purpose">
            <h2 id="t-purpose">1. 목적</h2>
            <p>이 약관은 AMATA company(이하 ‘운영자’)가 제공하는 TripDiary 웹과 앱(이하 ‘서비스’)을 이용할 때 운영자와 이용자의 권리, 의무, 책임을 정해요. 서비스를 이용하면 이 약관이 적용돼요. 개인정보를 다루는 방법은 <Link to="/privacy" className={styles.inline}>개인정보 처리방침</Link>에 따로 적었어요.</p>
          </section>
          <section className={styles.section} aria-labelledby="t-service">
            <h2 id="t-service">2. 서비스 내용</h2>
            <p>TripDiary는 여행 계획, 여행 중 기록, 사진 다이어리, 일정 공유, 같이 편집을 한곳에서 할 수 있게 돕는 서비스예요.</p>
            <ul>
              <li>로그인하지 않아도 쓸 수 있어요. 이때 기록은 이용자의 기기(브라우저나 앱) 안에만 저장돼요.</li>
              <li>카카오·구글·Apple 계정으로 로그인하면 클라우드 동기화, 일정 공유, 같이 편집, 신고와 차단을 쓸 수 있어요.</li>
              <li>여행 사진은 이용자의 기기에 저장해요. 로그인하면 줄인 사진을 본인 계정에도 저장해 다른 기기에서 보여요(설정에서 끌 수 있어요). 프로필 사진 1장도 로그인하면 계정에 저장해요.</li>
              <li>서비스는 지금 무료예요. 유료 기능을 두게 되면 미리 알리고, 이용자가 따로 고를 때만 요금을 받아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-account">
            <h2 id="t-account">3. 계정</h2>
            <ul>
              <li>로그인(계정 만들기)은 만 14세 이상만 할 수 있어요.</li>
              <li>TripDiary는 비밀번호를 두지 않고 카카오·구글·Apple 계정으로만 로그인해요. 그 계정을 안전하게 관리할 책임은 이용자에게 있어요.</li>
              <li>이용자는 언제든 설정 › 계정·보안의 ‘회원탈퇴’로 계정과 클라우드 기록을 지울 수 있어요. 자세한 방법은 <Link to="/account-deletion" className={styles.inline}>계정 삭제 안내</Link>에 있어요.</li>
              <li>이용자가 6번의 금지 행위를 하면 운영자는 공유 일정을 내리거나, 서비스 이용을 제한하거나, 계정을 지울 수 있어요. 급한 경우가 아니면 미리 이유를 알리고 의견을 낼 기회를 드려요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-content">
            <h2 id="t-content">4. 이용자 콘텐츠의 권리</h2>
            <ul>
              <li>이용자가 올리거나 쓴 사진, 감상, 메모 같은 콘텐츠의 권리는 이용자에게 있어요.</li>
              <li>서비스는 콘텐츠를 보관하고 보여 주는 등 서비스를 제공하는 데 필요한 범위에서만 이용 허락을 받아요. 그 밖의 목적으로는 쓰지 않아요.</li>
              <li>필요한 범위란 이용자의 기기와 클라우드에 저장하고, 로그인한 다른 기기로 동기화하고, 이용자가 고른 사람(공유 일정을 보는 사람, 같이 편집 멤버)에게 보여 주는 일이에요. 이를 위해 콘텐츠를 복제하거나 화면에 맞게 바꿔 보여 줄 수 있어요.</li>
              <li>일정을 ‘공개’나 ‘링크만’으로 공유하면, 그 일정을 볼 수 있는 다른 이용자가 보고 자기 여행으로 복사해 쓰는 것도 허락하는 것으로 봐요.</li>
              <li>이용 허락은 이용자가 콘텐츠를 지우거나, 공유를 멈추거나, 같이 편집에서 멤버를 빼거나, 회원탈퇴하면 그 범위에서 끝나요. 다만 그 전에 다른 이용자가 복사해 간 공유 일정과 같이 편집 멤버의 기기에 내려받은 사본은 그 이용자의 기록에 남아요.</li>
              <li>이용자는 올리는 콘텐츠를 쓸 권리가 있어야 해요. 다른 사람의 사진이나 글을 올려 생긴 문제는 올린 이용자가 책임져요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-sharing">
            <h2 id="t-sharing">5. 공유 일정과 같이 편집</h2>
            <ul>
              <li>공유 범위는 이용자가 골라요. ‘공개’ 일정은 로그인하지 않은 사람을 포함해 누구나 볼 수 있고, ‘링크만’ 일정은 링크를 아는 사람이 볼 수 있어요.</li>
              <li>같이 편집 멤버는 여행 전체(방문 기록, 감상, 경비, 동행자 이름 포함)를 보고 고칠 수 있어요. 믿을 수 있는 사람만 초대해 주세요. 소유자는 언제든 편집 링크를 끄거나 멤버를 뺄 수 있어요.</li>
              <li>문제가 있는 공유 일정은 그 일정의 ‘신고’나 <MailLink />로 알려 주세요. 운영자는 신고를 검토해 법령이나 이 약관을 어긴 일정을 내릴 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-banned">
            <h2 id="t-banned">6. 금지 행위</h2>
            <ul>
              <li>다른 사람의 권리(저작권, 초상, 개인정보)를 침해하는 콘텐츠를 올리거나 공유하는 일</li>
              <li>다른 사람의 이름, 연락처, 사는 곳 같은 개인정보를 그 사람의 동의 없이 공유 일정에 올리는 일</li>
              <li>음란하거나 폭력적인 내용, 혐오 표현, 광고·홍보 글을 공유 일정에 올리는 일</li>
              <li>다른 사람의 계정으로 로그인하거나 다른 사람인 척하는 일</li>
              <li>편집 링크나 공유 링크를 무작위로 넣어 보는 등, 허락받지 않은 여행이나 계정의 정보를 얻으려는 일</li>
              <li>자동화된 방법으로 서버에 지나치게 많은 요청을 보내거나, 보안 장치를 피하거나, 서비스를 변조하는 일</li>
              <li>서비스를 비정상적으로 이용하거나 운영을 방해하는 일</li>
              <li>법령에 어긋나거나 다른 이용자에게 피해를 주는 일</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-change">
            <h2 id="t-change">7. 서비스의 변경과 중단</h2>
            <ul>
              <li>운영자는 서비스를 낫게 하려고 기능을 바꾸거나 일부를 멈출 수 있어요. 이용자에게 중요한 변경은 미리 서비스 화면에 알려요.</li>
              <li>서비스를 끝내야 하면 30일 전부터 서비스 화면에 알리고, 그동안 이용자가 기록을 내려받을 수 있게 해요. 이용자의 기기에 저장된 기록은 서비스가 끝나도 남아요.</li>
              <li>점검, 장애, 서버·지도·로그인 같은 외부 서비스의 문제, 천재지변 같은 사정이 있으면 서비스가 잠시 멈출 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-liability">
            <h2 id="t-liability">8. 책임의 제한</h2>
            <ul>
              <li>서비스는 무료로 제공해요. 운영자는 법령이 허용하는 범위에서 운영자의 고의나 과실 없이 생긴 손해에 책임지지 않아요. 운영자의 고의나 중대한 과실로 생긴 손해는 책임져요.</li>
              <li>기기에만 저장된 기록(사진 포함)은 브라우저의 사이트 데이터 삭제, 앱 삭제, 기기 분실로 사라질 수 있어요. 중요한 기록은 설정의 기록 내려받기로 따로 보관해 주세요.</li>
              <li>지도, 장소 검색, 영업시간, 항공편, 추천 일정 같은 정보는 외부 서비스의 자료나 계산 결과라서 틀리거나 늦게 바뀔 수 있어요. 예약하거나 이동하기 전에 공식 정보로 확인해 주세요.</li>
              <li>공유 일정이나 같이 편집으로 이용자끼리 생긴 분쟁은 당사자끼리 해결하는 것이 원칙이에요. 운영자는 신고 처리처럼 필요한 범위에서 도와요.</li>
              <li>이용자가 법령이나 이 약관을 어겨 운영자나 다른 사람에게 손해가 생기면 그 이용자가 책임져요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-terms-change">
            <h2 id="t-terms-change">9. 약관의 변경</h2>
            <p>약관을 바꾸면 바뀐 내용과 시행일을 시행 7일 전부터 서비스 화면에 알려요. 이용자에게 불리하거나 중요한 변경은 30일 전부터 알려요. 바뀐 약관에 동의하지 않으면 이용을 멈추고 회원탈퇴할 수 있어요.</p>
          </section>
          <section className={styles.section} aria-labelledby="t-dispute">
            <h2 id="t-dispute">10. 준거법과 분쟁 해결</h2>
            <ul>
              <li>이 약관과 서비스 이용에는 대한민국 법을 적용해요.</li>
              <li>분쟁이 생기면 먼저 아래 문의처로 알려 주세요. 운영자는 성실히 협의해 해결하려고 노력해요.</li>
              <li>협의로 해결되지 않아 소송이 필요하면 민사소송법에 따른 관할 법원에서 다퉈요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="t-contact">
            <h2 id="t-contact">11. 문의</h2>
            <p>문의: <MailLink /> (<Link to="/support" className={styles.inline}>고객 지원</Link>)</p>
          </section>
          <section className={styles.section} aria-labelledby="t-effective">
            <h2 id="t-effective">부칙</h2>
            <p>이 약관은 {EFFECTIVE_DATE}부터 시행해요.</p>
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
      <PageHeader title="개인정보 처리방침" sub={`TripDiary 개인정보 처리방침 · ${EFFECTIVE_DATE} 시행`} />
      <Card label="개인정보 처리방침 내용">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="p-intro">
            <h2 id="p-intro">들어가며</h2>
            <p>AMATA company(이하 ‘운영자’)는 TripDiary 웹과 앱을 운영하면서 「개인정보 보호법」 제30조에 따라 이용자의 개인정보를 어떻게 처리하고 보호하는지 이 처리방침으로 알려요.</p>
            <p>TripDiary는 로그인하지 않아도 쓸 수 있고, 이때 여행 기록은 이 기기에만 저장돼요. 광고나 분석·추적 도구는 쓰지 않아요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-purpose">
            <h2 id="p-purpose">1. 개인정보의 처리 목적</h2>
            <ul>
              <li>회원 관리: 카카오·구글·Apple 계정으로 로그인, 본인 확인, 회원탈퇴 처리</li>
              <li>여행 동기화: 로그인한 여러 기기에서 같은 여행 기록을 쓰게 하기</li>
              <li>일정 공유: 이용자가 공유한 일정을 다른 사람이 보고 복사하게 하기</li>
              <li>같이 편집: 이용자가 초대한 사람과 여행을 함께 보고 고치게 하기</li>
              <li>이용자 보호와 안전: 신고 처리, 차단, 편집 링크를 무작위로 넣어 보는 시도 같은 부정 이용 막기</li>
              <li>문의 응대: 이메일로 받은 문의와 요청에 답하기</li>
            </ul>
            <p>이 목적 밖으로는 쓰지 않아요. 목적이 바뀌면 미리 알리고 법령에 따라 필요한 동의를 받아요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-items">
            <h2 id="p-items">2. 처리하는 개인정보 항목</h2>
            <p>반드시 내야 하는 정보는 없어요. 아래 정보는 이용자가 로그인하거나 해당 기능을 쓸 때만 처리해요.</p>
            <h3>이 기기에 저장되는 정보</h3>
            <p>기록은 먼저 이 기기에 저장돼요. 앱에서는 앱 안의 저장소를 쓰고, 휴대폰 브라우저의 기록과는 따로예요.</p>
            <ul>
              <li>IndexedDB: 여행(일정, 장소, 방문 기록, 감상, 준비물, 경비), 사진 파일, 사진 정보(촬영 시각·위치 등), 프로필(이름·사진), 공유 일정, 설정 값.</li>
              <li>localStorage: 화면 보기 방식, 서체·배경 같은 화면 설정, 쓰던 글과 저장 중인 변경의 임시 기록, 로그인 상태(로그인한 경우) 같은 값.</li>
              <li>로그인에 쓰는 값(localStorage): 로그인을 마치고 돌아갈 화면 주소(30분 동안), 첫 실행 로그인 화면에서 ‘나중에 할게요’를 골랐는지, 로그인하는 동안 쓰는 확인 값(로그인을 마치면 지워요).</li>
              <li>앱은 로그인 창을 연 시각을 앱 안의 작은 파일에 남겼다가 로그인이 끝나면 지워요. 로그인 창이 열린 사이 앱이 다시 시작돼도 로그인을 이어 가려고 써요.</li>
              <li>sessionStorage: 이번 방문에만 쓰는 값(화면 테마 선택, 화면 새로고침 표시 등). 탭을 닫으면 사라져요.</li>
            </ul>
            <p>설정 › 권한에서 위치 허용을 요청하면 권한을 확인하려고 지금 위치를 한 번 읽을 수 있어요. 위치 값은 저장하거나 보내지 않아요. Android·iOS 앱은 위치 권한을 요청하지 않아요.</p>
            <p>로그인, 클라우드 동기화, 일정 공유, 같이 편집에는 Supabase 서버(서울 지역)를 써요. 서버와는 암호화한 연결(HTTPS)로 주고받아요.</p>
            <p>로그인하지 않으면 여행 기록을 서버에 올리지 않아요.</p>
            <h3>로그인 계정</h3>
            <ul>
              <li>카카오, 구글, Apple 계정으로만 로그인해요. TripDiary는 비밀번호를 받거나 저장하지 않아요.</li>
              <li>카카오로 로그인하면 카카오에서 닉네임, 이메일, (동의한 경우) 프로필 사진을 받아요. 구글로 로그인하면 이메일과 이름·프로필 사진을, Apple로 로그인하면 이메일(이메일 가리기를 고르면 Apple이 만든 전달용 주소)과 처음 로그인할 때의 이름을 받아요.</li>
              <li>받은 프로필 정보(닉네임·이름, 프로필 사진 주소, 제공자의 사용자 식별값, 이메일)와 로그인한 계정 종류, 계정을 만든 시각과 마지막 로그인 시각은 로그인 서버(Supabase)가 계정과 함께 보관해요.</li>
              <li>앱 화면은 이 중 이메일, 로그인한 계정 종류, 계정 식별값만 읽어요. 화면에 보이는 이름과 사진은 이용자가 프로필에서 정한 것이고, 제공자에게서 받은 이름이나 사진은 보여 주지 않아요.</li>
              <li>Apple이 처음 로그인할 때 이름을 주면 그 이름을 계정 정보에 저장해요.</li>
            </ul>
            <h3>여행 동기화</h3>
            <ul>
              <li>로그인하면 동기화가 저절로 켜지고, 이 기기에 있던 여행도 올라가요(샘플 여행 제외). 설정 › 계정·보안에서 끌 수 있어요.</li>
              <li>올라가는 정보: 여행 이름, 날짜, 시간대, 여행지(도시·나라·좌표), 동행 유형과 동행자 이름, 여행 스타일, 예산, 숙소, 장소(이름·주소·좌표·메모·링크·영업시간·예약 시각·번역), 일정, 방문 기록, 날짜별 감상, 준비물, 경비(낸 사람과 나눈 사람 이름 포함). 공유 일정을 복사해 만든 여행이면 원본의 제목과 작성자 이름도 올라가요.</li>
              <li>사진으로 여행이나 방문 기록을 만들면, 사진에서 정한 날짜와 시각, 머문 곳 이름, 사진 위치로 고른 도시와 그 도시의 좌표가 여행에 담겨 올라가요. 사진에 담긴 GPS 좌표 자체는 여행에 담지 않아요(사진 정보로는 올라가요. 아래 ‘여행 사진 저장’).</li>
              <li>올라가지 않는 정보: 설정 값. 여행 사진과 사진 정보는 아래 ‘여행 사진 저장’을 봐 주세요. 여행에는 대표 이미지 등으로 고른 사진의 식별값이 담길 수 있어요.</li>
              <li>이 기기를 다른 계정과 동기화한 적이 있으면, 새 계정에는 먼저 묻고 올려요.</li>
            </ul>
            <h3>여행 사진 저장(로그인했을 때)</h3>
            <ul>
              <li>로그인한 뒤 다이어리에 넣는 사진은 계정에도 저장해, 같은 계정의 다른 기기에서 똑같이 보여요. 그 전에 이 기기에 넣어 둔 사진은 먼저 묻고, ‘모두 계정에 저장’을 고른 때만 올려요.</li>
              <li>올라가는 정보: 작게 줄인 사진과 썸네일(파일 안의 촬영 정보는 지워요), 사진 정보(파일 이름, 촬영 시각과 시간대, 촬영 위치, 기기 이름, 연결한 날짜와 장소, 사진 메모). 원본 사진은 올리지 않아요.</li>
              <li>본인만 읽을 수 있는 비공개 저장소에 둬요. 같이 편집하는 멤버나 공유 일정을 보는 사람에게는 보이지 않아요.</li>
              <li>사진을 지우면 서버의 사진 파일과 정보도 지우고, 다른 기기에 알리기 위한 삭제 표시(사진·여행 식별값과 시각)를 남겨요. 여행을 지우고 동기화하면 그 여행의 사진도 서버에서 지워요. 회원탈퇴하면 모두 지워요.</li>
              <li>설정 › 계정·보안에서 이 기기만 끌 수 있어요. 끄기 전에 올린 사진은 계정에 남아요.</li>
            </ul>
            <h3>일정 공유(공유할 때만)</h3>
            <ul>
              <li>올라가는 정보: 여행 이름, 작성자 이름, 계정 식별값, 여행지(도시·나라·좌표)와 시간대, 다녀온 달과 일수, 동행 유형과 여행 스타일, 일차별 장소 이름·분류·좌표·시각·머무는 시간. 장소 메모는 고른 경우에만 올라가요. 다른 공유 일정을 복사해 만든 여행이면 원본의 제목과 작성자 이름도 올라가요.</li>
              <li>올라가지 않는 정보: 사진, 동행자 이름, 예산, 숙소, ‘공유에서 빼기’를 켠 장소, 방문 기록, 감상, 준비물, 경비, 정확한 날짜.</li>
              <li>‘공개’ 일정은 로그인하지 않은 사람을 포함해 누구나 볼 수 있고, ‘링크만’ 일정은 링크를 아는 사람이 볼 수 있어요.</li>
              <li>로그인하지 않아도 공유 일정을 둘러보거나 링크를 열 수 있어요. 이때 검색 조건이나 링크 식별값이 서버로 가요.</li>
              <li>로그인한 상태에서 다른 사람의 일정을 복사하면, 복사 수를 한 번만 세려고 내 계정과 그 일정을 기록해요.</li>
            </ul>
            <h3>같이 편집(초대하거나 참여할 때만)</h3>
            <ul>
              <li>같이 편집하는 여행의 멤버(소유자 포함)는 그 여행 전체를 보고 고칠 수 있어요. 여행 동기화로 올라가는 모든 내용(방문 기록, 감상, 경비, 동행자 이름 포함)과 항목마다 마지막으로 고친 사람이 보여요.</li>
              <li>다른 멤버에게는 내 닉네임과 계정 식별값이 보여요. 닉네임은 서버의 프로필에 저장해요. 이메일은 다른 멤버에게 보이지 않아요.</li>
              <li>프로필 동기화: 로그인하면 프로필 이름을 닉네임으로 서버의 프로필에 저장하고, 프로필 사진(줄인 사진과 썸네일)을 본인만 읽을 수 있는 비공개 저장소에 올려 같은 계정의 다른 기기에서도 보이게 해요. 사진 정보(촬영 위치 등)는 지우고 올려요. 이 기기에서 클라우드 동기화를 끄면 사진은 올리지 않아요. 기본 사진으로 되돌리면 서버의 사진도 지워요.</li>
              <li>같이 편집하는 여행을 열어 두면, 지금 보고 있는지와 어느 칸을 고치고 있는지가 실시간으로 다른 멤버에게 보여요. 이 표시는 저장하지 않아요.</li>
              <li>이메일로 초대하면 메일을 보내지 않고, 초대한 주소를 서버에 보관해 그 주소로 로그인한 사람에게만 초대를 보여 줘요. 상대가 받거나 거절하면, 또는 소유자가 초대를 끄거나 그 멤버를 빼거나 여행을 지우면 주소를 지워요.</li>
              <li>편집 링크를 가진 사람은 로그인하면 여행 이름과 소유자 닉네임을 볼 수 있어요. 링크는 7일 동안 10번까지 쓸 수 있고, 소유자가 언제든 끌 수 있어요.</li>
              <li>맞지 않는 편집 링크로 들어오면 부정 이용을 막으려고 내 계정의 실패 횟수와 시작 시각을 기록해요(1시간 단위로 다시 세요).</li>
              <li>멤버가 나가거나 빠져도, 소유자가 여행을 지우거나 회원탈퇴해도, 그동안 멤버 기기에 내려받은 내용은 그 기기에 사본으로 남아요.</li>
            </ul>
            <h3>신고와 차단</h3>
            <ul>
              <li>신고(로그인 필요): 신고한 계정, 일정, 신고 사유, 시각을 저장해요. 검토는 서버 관리 화면에서 해요.</li>
              <li>차단: 이 기기에 저장해요. 로그인한 상태면 내 계정, 차단한 작성자의 계정 식별값과 이름, 시각을 서버에도 저장해요.</li>
            </ul>
            <h3>문의</h3>
            <p>이메일로 문의하면 보낸 이메일 주소와 문의 내용, 함께 적은 정보(예: 쓰는 기기)를 받아요.</p>
            <h3>접속 정보</h3>
            <p>화면을 열거나 서버를 부를 때 IP 주소, 브라우저·기기 정보, 요청 시각과 주소 같은 접속 정보가 웹 호스팅(Vercel)과 Supabase에 전달되고, 두 회사가 서비스 운영과 보안을 위해 기록할 수 있어요. TripDiary가 이 정보를 따로 모아 분석하지는 않아요.</p>
            <h3>사진 정보(EXIF)</h3>
            <ul>
              <li>사진을 일정에 연결하기 위해 촬영 시각과 시간대, 위치(GPS, 있을 때만), 기기 이름(카메라·휴대폰 기종)을 이 기기 안에서 읽어요. 필요한 값은 이 기기에 저장해요.</li>
              <li>여행 사진 파일과 사진 정보는 로그인했을 때만 본인 계정에 저장해요(위 ‘여행 사진 저장’. 프로필 사진은 위 ‘프로필 동기화’). 사진으로 만든 여행 내용은 동기화되고(위 ‘여행 동기화’), 사진 위치를 지도에 표시하면 지도 서비스에 그 주변 지도를 요청해요(8번).</li>
              <li>파일 수정일이나 기기의 현재 위치는 쓰지 않아요.</li>
              <li>카메라 확인하기로 고른 사진 1장은 시간·위치 기록 여부만 보고 저장하지 않아요.</li>
              <li>일정을 공유할 때 사진과 사진 정보는 올리지 않아요. 일정에 있는 장소의 좌표는 공유돼요.</li>
              <li>직접 내려받는 백업 파일에는 사진 정보(촬영 위치 포함)가 들어가요. 파일을 다른 사람에게 보낼 때는 확인해 주세요.</li>
              <li>Android 앱은 고른 사진의 촬영 위치를 읽으려고 사진 접근 권한과 사진 위치 권한을 요청해요. 사진 보관함을 목록으로 읽거나 훑지 않아요. 거절해도 사진은 넣을 수 있고, 촬영 위치가 빠질 수 있어요.</li>
              <li>iOS 앱은 고른 사진의 촬영 위치를 읽으려고 사진 보관함 권한을 물어요. 거절해도 사진은 넣을 수 있어요. 고른 사진은 앱 임시 폴더에 잠시 복사했다가 지워요.</li>
            </ul>
            <h3>항공권 캡처 읽기</h3>
            <ul>
              <li>왕복 항공편 팝업에서 항공권 캡처를 고르면, 편명·공항·날짜·시각을 이 기기 안에서 글자 인식으로 읽어 입력칸에 채워요.</li>
              <li>캡처 이미지와 읽은 글자는 서버로 보내지 않고 저장하지도 않아요. 채운 값은 저장 버튼을 누를 때만 일정에 들어가요.</li>
              <li>처음 한 번 글자 인식 도구(약 7MB)를 TripDiary 서버에서 받아 브라우저 저장소에 보관해요. 다른 회사 서버에는 요청하지 않아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-retention">
            <h2 id="p-retention">3. 보유·이용 기간</h2>
            <ul>
              <li>계정과 클라우드 기록(프로필, 여행, 공유 일정, 신고·차단·복사 기록, 같이 편집 멤버 기록): 회원탈퇴할 때까지 보관해요. 그 전이라도 이용자가 지우면 그때 지워요(4번).</li>
              <li>이메일 초대 주소: 초대가 대기 중인 동안만 보관해요.</li>
              <li>편집 링크: 링크 원문은 저장하지 않고 확인용 값(해시)만 그 여행이 클라우드에서 지워질 때까지 둬요. 링크는 7일이 지나거나 10번 쓰면 더는 쓸 수 없어요.</li>
              <li>편집 링크 실패 횟수: 1시간 단위로 다시 세고, 회원탈퇴할 때 지워요.</li>
              <li>같이 편집의 실시간 표시: 저장하지 않아요.</li>
              <li>문의 메일: 문의 처리를 마치고 1년이 지나면 지워요.</li>
              <li>접속 정보: Vercel과 Supabase가 서비스 운영과 보안을 위해 각자 정한 기간 동안 보관해요. TripDiary가 따로 받아 보관하지 않아요.</li>
              <li>이 기기의 기록: 이용자가 지울 때까지 남아요. 브라우저의 사이트 데이터를 지우거나 앱을 삭제하면 사라질 수 있어요.</li>
              <li>지금은 법령에 따라 따로 보관하는 정보가 없어요. 법령이 보관을 요구하게 되면 그 기간 동안 다른 정보와 나눠 보관해요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-destroy">
            <h2 id="p-destroy">4. 파기 절차와 방법</h2>
            <ul>
              <li>절차: 보유 기간이 끝나거나 처리 목적을 이루면 지체 없이 지워요. 회원탈퇴는 누르는 즉시 처리돼요.</li>
              <li>방법: 서버의 전자 정보는 데이터베이스에서 지워 되살릴 수 없게 해요. 종이 문서로는 개인정보를 보관하지 않아요.</li>
              <li>서버 백업: 운영 중인 데이터베이스에서는 바로 지워요. 서버를 운영하는 Supabase가 장애 복구용으로 백업을 두는 경우, 지운 정보가 그 백업의 보관 주기 동안 남을 수 있어요. 백업은 장애 복구 말고는 쓰지 않고, 주기가 지나면 사라져요.</li>
              <li>
                설정 › 화면·데이터의 ‘빈 여행장으로 초기화’는 이 기기의 여행·사진·설정을 지워요. 로그인 상태와 일부 임시 저장 값은 남아요. 로그인해 동기화하는 중에 초기화하면 이미 올린 여행도 클라우드에서 삭제될 수 있어요.{' '}
                <Link to="/settings?tab=general" className={styles.inline}>화면·데이터 열기</Link>
              </li>
              <li>iOS 앱이 사진을 넣으려고 앱 임시 폴더에 잠시 복사한 사진은 다 읽으면 지워요.</li>
              <li>여행을 지우고 동기화하면 클라우드의 여행 내용을 비우고, 다른 기기에 알리기 위한 삭제 표시(여행 식별값과 시각)를 남겨요.</li>
              <li>같이 편집: 끝난 이메일 초대(받음·거절·끔)는 주소를 비우고, 초대한 시각과 여행만 여행이 클라우드에서 지워질 때까지 남아요. 멤버가 나가거나 빠지면 멤버 기록을 지워요.</li>
              <li>공유를 멈추면 서버의 공유 일정과 그 일정의 신고·복사 기록을 지워요. 로그인한 상태에서 차단을 풀면 서버의 차단 기록을 지워요.</li>
              <li>설정 › 계정·보안에서 회원탈퇴를 하면 클라우드의 계정, 여행, 공유 일정, 신고·차단·복사 기록(다른 사람이 나를 차단한 기록 포함), 프로필(프로필 사진 포함), 계정에 저장한 여행 사진, 같이 편집 멤버 기록과 내가 만든 여행의 초대를 지워요.</li>
              <li>Apple로 가입했다면 회원탈퇴할 때 Apple 쪽 연결도 끊어요(Apple에 로그인 토큰 철회를 요청해요). 이를 위해 탈퇴 직전에 Apple로 한 번 더 확인하고, 그때 받은 값은 철회 요청에만 써요. Apple 토큰은 서버에 보관하지 않아요. 확인 중에는 이 기기의 로그인 정보에 잠깐 있다가 확인이 끝나면 지워요.</li>
              <li>회원탈퇴를 해도 이 기기의 기록은 남아요. 다른 사람이 이미 복사해 간 일정(원본 제목과 작성자 이름 포함)은 그 사람의 기록에 남아요.</li>
              <li>앱을 지웠어도 <Link to="/account-deletion" className={styles.inline}>계정 삭제 안내</Link>를 보고 웹에서 계정을 지울 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-third">
            <h2 id="p-third">5. 개인정보의 제3자 제공</h2>
            <p>이용자의 개인정보를 제3자에게 제공하지 않아요. 다만 법령에 특별한 규정이 있거나, 수사기관이 법령에 정한 절차에 따라 요청하는 경우는 예외예요.</p>
            <p>이용자가 직접 공유한 일정과 같이 편집 멤버에게 보이는 정보는 이용자가 고른 사람에게 보여 주는 것이고, 그 범위는 2번에 적었어요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-outsourcing">
            <h2 id="p-outsourcing">6. 개인정보 처리 위탁</h2>
            <p>서비스를 제공하려고 아래 회사에 개인정보 처리를 맡겨요. 각 회사의 서비스 약관과 개인정보 보호 조건에 따라 맡긴 일 말고는 개인정보를 쓰지 못하게 하고, 맡기는 회사나 일이 바뀌면 이 처리방침으로 알려요.</p>
            <ul>
              <li>Supabase Inc.: 로그인, 데이터베이스 저장(계정, 여행, 공유 일정, 같이 편집, 신고·차단), 같이 편집의 실시간 표시 전달</li>
              <li>Vercel Inc.: 웹·앱 화면 제공(호스팅), 항공편 조회 서버 기능 실행</li>
              <li>Google LLC(Gmail): 문의 메일 받기와 보관</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-transfer">
            <h2 id="p-transfer">7. 개인정보의 국외 이전</h2>
            <p>6번의 회사는 국외 회사라서 「개인정보 보호법」 제28조의8에 따라 아래와 같이 알려요. 서비스 이용 계약을 이행하는 데 필요한 처리 위탁과 보관이에요.</p>
            <h3>Supabase Inc. (미국)</h3>
            <ul>
              <li>저장 위치: 대한민국 서울 지역(ap-northeast-2)의 서버. 미국 회사가 운영하고 관리를 위해 국외에서 접근할 수 있어 국외 이전으로 알려요.</li>
              <li>이전하는 항목: 2번의 로그인 계정, 여행 동기화, 일정 공유, 같이 편집, 신고와 차단 정보, 접속 정보</li>
              <li>이전 시기와 방법: 로그인하거나 해당 기능을 쓸 때마다 암호화한 연결(HTTPS)로 보내요.</li>
              <li>이용 목적과 보유 기간: 1번의 목적, 3번의 기간(회원탈퇴할 때까지)</li>
              <li>연락처: supabase.com/privacy 에 적힌 개인정보 문의처</li>
            </ul>
            <h3>Vercel Inc. (미국)</h3>
            <ul>
              <li>처리 위치: 미국과 Vercel이 운영하는 여러 나라의 전송망 서버</li>
              <li>이전하는 항목: 접속 정보(IP 주소, 브라우저·기기 정보, 요청 시각과 주소), 항공편 조회를 쓸 때의 편명과 출발 날짜</li>
              <li>이전 시기와 방법: 화면을 열거나 항공편을 조회할 때 암호화한 연결(HTTPS)로 보내요.</li>
              <li>이용 목적과 보유 기간: 화면 제공과 보안, Vercel이 정한 접속 기록 보관 기간</li>
              <li>연락처: vercel.com/legal/privacy-policy 에 적힌 개인정보 문의처</li>
            </ul>
            <h3>Google LLC (미국)</h3>
            <ul>
              <li>이전하는 항목: 문의할 때 보낸 이메일 주소와 문의 내용</li>
              <li>이전 시기와 방법: 이용자가 문의 메일을 보낼 때 이메일로 보내져요.</li>
              <li>이용 목적과 보유 기간: 문의 응대, 처리를 마치고 1년</li>
              <li>연락처: policies.google.com/privacy 에 적힌 개인정보 문의처</li>
            </ul>
            <h3>거부 방법과 영향</h3>
            <p>국외 이전을 원하지 않으면 로그인하지 않고 이 기기에서만 쓰거나, 이미 로그인했다면 회원탈퇴해 주세요. 이때 동기화, 일정 공유, 같이 편집은 쓸 수 없어요. 웹과 앱 화면은 Vercel을 거쳐 열리기 때문에 접속 정보의 전달은 피할 수 없어요. 문의는 이메일로만 받아요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-external">
            <h2 id="p-external">8. 기능을 쓸 때 연결되는 외부 서비스</h2>
            <p>아래 기능을 쓰면 이용자의 기기나 TripDiary 서버가 해당 서비스에 바로 요청해요. IP 주소와 브라우저 정보도 함께 전달될 수 있고, 각 서비스는 자기 개인정보 처리방침에 따라 처리해요.</p>
            <ul>
              <li>지도: 지도를 보여 줄 때 OpenStreetMap에 보고 있는 지역의 지도를 요청해요. 운영자가 구글 지도를 설정한 경우에는 Google에 요청해요. 다이어리 지도에 사진 위치를 표시하면 그 주변 지역이 요청에 드러나요.</li>
              <li>장소 검색: 장소를 검색하면 검색어와 여행지 주변 위치가 OpenStreetMap(Nominatim)으로 가요. 운영자가 구글 지도를 설정한 경우에는 Google로 가고, 고른 장소의 정보도 Google에 요청해요.</li>
              <li>로그인: 카카오·구글·Apple로 로그인하면 그 회사의 로그인 화면이 열려요. 그 화면에서 입력한 정보는 그 회사가 처리하고, 동의한 프로필 정보만 TripDiary 로그인 서버로 와요(2번).</li>
              <li>항공편 조회(운영자가 켠 경우): 편명과 출발 날짜가 TripDiary 서버(Vercel)를 거쳐 항공 정보 서비스(AeroDataBox·RapidAPI, 운영자가 켠 경우 AirLabs)로 가요. 이용자를 알아볼 수 있는 정보는 함께 보내지 않아요.</li>
              <li>번역·지도 링크: 번역 사이트(Papago, Google 번역)나 구글 지도 링크를 누르면 번역할 글이나 장소 이름이 주소에 담겨 그 서비스로 가요. 일정의 ‘길찾기’를 누르면 앞 일정과 이 일정 장소의 좌표가 구글 지도로 가요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-rights">
            <h2 id="p-rights">9. 이용자의 권리와 행사 방법</h2>
            <ul>
              <li>이용자는 언제든 개인정보의 열람, 정정, 삭제, 처리 정지를 요구하고, 회원탈퇴로 동의를 거둘 수 있어요.</li>
              <li>로그인하지 않고도 여행을 기록할 수 있어요.</li>
              <li>설정 › 계정·보안에서 클라우드 동기화를 끄거나 기록을 내려받을 수 있어요. 동기화를 꺼도 이미 올린 기록은 남아요.</li>
              <li>설정 › 화면·데이터에서 이 기기의 여행·사진·설정을 지울 수 있어요. 지우기 전에 4번을 확인해 주세요.</li>
              <li>공유는 언제든 멈출 수 있고, 차단도 풀 수 있어요.</li>
              <li>앱에서 직접 할 수 없는 요청은 <MailLink />로 보내 주세요. 요청을 받은 날부터 10일 안에 처리하고 결과를 알려 드려요. 본인인지 확인하려고 가입한 이메일 주소에서 보내 달라고 부탁할 수 있어요.</li>
              <li>법정대리인이나 이용자에게 위임받은 사람도 요청할 수 있어요. 이때는 위임 사실을 확인할 수 있는 자료를 함께 보내 주세요.</li>
              <li>법령에 따라 요청을 들어줄 수 없으면 그 이유를 알려 드려요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-security">
            <h2 id="p-security">10. 안전성 확보 조치</h2>
            <ul>
              <li>관리: 개인정보를 다룰 수 있는 사람을 운영자로 한정하고, 서비스에 필요한 정보만 받아요.</li>
              <li>전송 암호화: 서버와 화면은 모두 암호화한 연결(HTTPS)로 주고받아요.</li>
              <li>접근 통제: 데이터베이스는 본인과 본인이 초대한 멤버만 그 기록을 읽고 쓰도록 행 단위 접근 규칙을 둬요.</li>
              <li>최소 보관: 비밀번호를 받지 않고, 편집 링크는 원문 대신 확인용 값(해시)만 저장하고, 맞지 않는 링크를 거듭 넣으면 막아요.</li>
              <li>비밀 키 관리: 서버용 키는 서버 환경 설정에만 두고 화면 코드에 넣지 않아요.</li>
              <li>물리적 보호: 서버는 Supabase와 Vercel이 관리하는 데이터센터에 있고, 출입 통제 같은 물리적 보호는 그 회사들이 맡아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-cookies">
            <h2 id="p-cookies">11. 자동 수집 장치의 설치·운영과 거부</h2>
            <ul>
              <li>TripDiary는 쿠키를 만들지 않아요. 대신 2번의 ‘이 기기에 저장되는 정보’에 적은 기기 저장소(localStorage, IndexedDB, sessionStorage)를 써요. 이 값은 이 기기에 있고, 로그인 상태 값은 서버와 주고받을 때 본인 확인에 써요.</li>
              <li>광고를 위한 행태정보(방문·이용 기록)를 모으지 않고, 광고·분석·추적 도구를 쓰지 않아요.</li>
              <li>운영자가 구글 지도를 설정한 경우, 지도를 불러올 때 Google이 자기 정책에 따라 쿠키 같은 저장 장치를 쓸 수 있어요.</li>
              <li>거부 방법: 브라우저 설정의 ‘쿠키 및 사이트 데이터’에서 이 사이트의 저장을 막거나 지울 수 있어요. 앱은 설정 › 화면·데이터의 초기화나 앱 삭제로 지울 수 있어요. 저장을 막으면 기록을 남길 수 없고 로그인이 유지되지 않아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-children">
            <h2 id="p-children">12. 만 14세 미만 아동의 개인정보</h2>
            <ul>
              <li>로그인(계정 만들기)은 만 14세 이상만 할 수 있어요. 법정대리인 동의 절차를 두지 않아서 만 14세 미만 아동의 개인정보를 일부러 받지 않아요.</li>
              <li>로그인하지 않고 쓰면 여행 기록은 이 기기에만 저장돼요.</li>
              <li>만 14세 미만 아동의 계정이 만들어진 것을 알게 되면 지체 없이 지워요. 법정대리인은 <MailLink />로 삭제를 요청할 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-officer">
            <h2 id="p-officer">13. 개인정보 보호책임자</h2>
            <ul>
              <li>개인정보 보호책임자: AMATA company 운영자</li>
              <li>연락처: <MailLink /></li>
              <li>개인정보에 관한 문의, 불만, 피해 구제, 열람 요청은 위 연락처로 보내 주세요. 지체 없이 답하고 처리해요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-remedy">
            <h2 id="p-remedy">14. 권익침해 구제 방법</h2>
            <p>개인정보 침해로 상담이나 구제가 필요하면 아래 기관에 문의할 수 있어요.</p>
            <ul>
              <li>개인정보침해신고센터(한국인터넷진흥원): 국번 없이 118, privacy.kisa.or.kr</li>
              <li>개인정보분쟁조정위원회: 1833-6972, www.kopico.go.kr</li>
              <li>대검찰청: 국번 없이 1301, www.spo.go.kr</li>
              <li>경찰청: 국번 없이 182, ecrm.police.go.kr</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-changes">
            <h2 id="p-changes">15. 처리방침의 변경</h2>
            <ul>
              <li>처리방침을 바꾸면 바뀐 내용과 시행일을 시행 7일 전부터 이 화면에 알려요. 처리하는 항목이나 목적이 늘어나는 것처럼 이용자 권리에 중요한 변경은 30일 전부터 알리고, 필요하면 다시 동의를 받아요.</li>
              <li>시행일: {EFFECTIVE_DATE}</li>
            </ul>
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

/**
 * 계정 삭제 안내. Google Play에 넣는 웹 주소라서 로그인하지 않아도 읽을 수 있어야 해요.
 * 버튼 이름은 설정 › 계정·보안(SecurityTab), 지워지는 범위는 delete_my_account()와 맞춰요.
 */
function AccountDeletion() {
  return (
    <div className={styles.page}>
      <PageHeader title="계정 삭제" sub="TripDiary 계정과 클라우드 기록 지우기" />
      <Card label="TripDiary 계정 삭제 안내">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="d-web">
            <h2 id="d-web">1. 웹에서 직접 삭제하기</h2>
            <p>TripDiary 앱을 지웠어도 휴대폰이나 컴퓨터의 브라우저에서 계정을 삭제할 수 있어요. 앱을 쓰고 있다면 앱의 설정에서도 지울 수 있어요.</p>
            <ol>
              <li>이 웹에 로그인해요. 처음 가입한 방법(카카오·구글·Apple 중 하나)으로 로그인해요.</li>
              <li>설정 › 계정·보안을 열어요.</li>
              <li>‘회원탈퇴’를 눌러요.</li>
              <li>확인창에서 ‘탈퇴하고 클라우드 기록 지우기’를 눌러요. 바로 지워지고 되돌릴 수 없어요.</li>
              <li>Apple로 가입했다면 Apple로 한 번 더 확인해요. 그러면 Apple 쪽 연결도 끊어요. 확인하지 못했다면 아이폰 설정 › 내 이름 › 로그인 및 보안 › Apple로 로그인, 또는 appleid.apple.com › 로그인 및 보안 › Apple로 로그인에서 TripDiary를 골라 직접 끊을 수 있어요.</li>
            </ol>
            <div className={styles.links}>
              <LoginLinkButton returnTo="/account-deletion" />
              <LinkButton to="/settings?tab=security">계정·보안 열기</LinkButton>
            </div>
          </section>
          <section className={styles.section} aria-labelledby="d-help">
            <h2 id="d-help">2. 로그인할 수 없을 때</h2>
            <p>카카오·구글·Apple 계정에 로그인할 수 없다면 그 계정을 먼저 되찾은 뒤 위 순서로 삭제해요. TripDiary는 따로 비밀번호를 두지 않아요.</p>
            <ul>
              <li>그래도 로그인할 수 없으면 가입한 이메일 주소를 알려 주고 삭제를 요청해요. 요청할 곳: <MailLink /></li>
              <li>요청을 받은 날부터 10일 안에 지우고 결과를 이메일로 알려 드려요. 본인인지 확인하려고 가입한 이메일 주소에서 보내 달라고 부탁할 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="d-deleted">
            <h2 id="d-deleted">3. 지워지는 것</h2>
            <ul>
              <li>로그인 계정과 서버의 프로필</li>
              <li>클라우드에 올린 여행(일정, 장소, 방문 기록, 감상, 준비물, 경비 포함)</li>
              <li>공유한 일정</li>
              <li>신고·차단·복사 기록(다른 사람이 나를 차단한 기록 포함)</li>
              <li>같이 편집의 멤버 기록, 내가 만든 여행의 초대(편집 링크·이메일 초대)</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="d-kept">
            <h2 id="d-kept">4. 남는 것</h2>
            <ul>
              <li>휴대폰 앱이나 브라우저에 저장된 여행과 사진. 계정에 저장한 여행 사진과 프로필 사진은 탈퇴할 때 서버에서 지우고, 기기에 있는 사진은 그대로 남아요.</li>
              <li>
                삭제하려고 로그인한 브라우저에도 클라우드의 여행이 내려와 남을 수 있어요. 함께 쓰는 기기라면 탈퇴를 마친 뒤 설정 › 화면·데이터의 ‘빈 여행장으로 초기화’로 지워 주세요.{' '}
                <Link to="/settings?tab=general" className={styles.inline}>화면·데이터 열기</Link>
              </li>
              <li>다른 사람이 이미 복사해 간 일정(원본 제목과 작성자 이름 포함)</li>
              <li>내가 만든 여행을 같이 편집하던 멤버의 기기에 남은 사본. 내가 멤버로 참여했던 여행은 소유자의 여행이라 남아요(내가 마지막으로 고친 사람 표시는 지워요).</li>
              <li>접속 기록: Vercel과 Supabase가 서비스 운영과 보안을 위해 각자 정한 기간 동안 보관해요.</li>
              <li>서버 백업: 운영 중인 데이터베이스에서는 바로 지워요. Supabase가 장애 복구용으로 백업을 두는 경우 그 보관 주기 동안 남을 수 있고, 복구 말고는 쓰지 않아요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="d-partial">
            <h2 id="d-partial">5. 계정은 두고 일부만 지우기</h2>
            <ul>
              <li>여행: 여행 수정 화면에서 ‘여행 삭제’를 하고 동기화하면 클라우드의 여행 내용을 비워요. 다른 기기에 알리기 위한 삭제 표시(여행 식별값과 시각)는 남아요.</li>
              <li>공유 일정: ‘공유 멈추기’를 하면 서버의 공유 일정과 그 일정의 신고·복사 기록을 지워요.</li>
              <li>차단 기록: 로그인한 상태에서 설정 › 계정·보안의 ‘차단 해제’를 하면 서버의 차단 기록을 지워요.</li>
            </ul>
          </section>
        </div>
      </Card>
      <div className={styles.links}>
        <LinkButton to="/privacy" size="sm">개인정보 처리방침</LinkButton>
      </div>
    </div>
  );
}

/** 고객 지원. 스토어의 "지원 URL"로 쓰는 공개 화면이라 로그인 없이 읽을 수 있어야 해요. */
function Support() {
  return (
    <div className={styles.page}>
      <PageHeader title="고객 지원" sub="TripDiary 문의와 도움말" />
      <Card label="TripDiary 고객 지원">
        <div className={styles.sections}>
          <section className={styles.section} aria-labelledby="s-contact">
            <h2 id="s-contact">문의하기</h2>
            <p>
              궁금한 점, 오류, 제안은 <MailLink />로 보내 주세요. 오류라면 쓰고 있는 기기(예: 갤럭시, 아이폰, PC 브라우저)와 어떤 화면에서 생겼는지 함께 적어 주시면 빨리 확인할 수 있어요.
            </p>
            <div className={styles.links}>
              <LinkButton to={`mailto:${SUPPORT_EMAIL}`} size="sm">
                이메일 보내기
              </LinkButton>
            </div>
          </section>
          <section className={styles.section} aria-labelledby="s-help">
            <h2 id="s-help">자주 찾는 안내</h2>
            <ul>
              {isCloudConfigured() ? (
                <li>{VERSION_COPY.cloud} 로그인은 카카오·구글·Apple 계정으로 해요.</li>
              ) : (
                <li>
                  {VERSION_COPY.local} {VERSION_COPY.localMove}
                </li>
              )}
              <li>{isCloudConfigured() ? '로그인하면 다이어리에 넣은 사진이 계정에 저장돼 다른 기기에서도 똑같이 보여요. 로그인하기 전에 넣은 사진은 다이어리에서 ‘모두 계정에 저장’을 골라 주세요.' : '여행 사진은 기기에만 저장되고 서버로 올라가지 않아요. 다른 기기에서 보려면 각 기기에 사진을 넣어 주세요.'}</li>
              {isCloudConfigured() ? <li>함께 편집은 여행 계획 화면의 ‘함께 편집’에서 편집 링크를 보내거나 이메일로 초대해요.</li> : null}
              <li>
                이 기기의 기록을 모두 지우려면 설정 › 화면·데이터의 ‘빈 여행장으로 초기화’를 써요. <Link to="/settings?tab=general" className={styles.inline}>화면·데이터 열기</Link>
              </li>
              <li>
                계정과 클라우드 기록을 지우려면 <Link to="/account-deletion" className={styles.inline}>계정 삭제 안내</Link>를 봐 주세요.
              </li>
              <li>
                다른 사람이 공개한 일정에 문제가 있으면 그 일정의 ‘신고’를 눌러 주세요. 급하면 <MailLink />로도 알려 주세요.
              </li>
            </ul>
          </section>
        </div>
      </Card>
      <div className={styles.links}>
        <LinkButton to="/privacy" size="sm">개인정보 처리방침</LinkButton>
        <LinkButton to="/terms" size="sm">이용약관</LinkButton>
      </div>
    </div>
  );
}

/** /terms · /privacy · /account-deletion · /support */
export default function LegalPage() {
  const path = useLocation().pathname.replace(/\/+$/, '');
  if (path === '/account-deletion') return <AccountDeletion />;
  if (path === '/support') return <Support />;
  return path === '/privacy' ? <Privacy /> : <Terms />;
}
