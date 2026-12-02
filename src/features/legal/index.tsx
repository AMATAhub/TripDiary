import { Link, useLocation } from 'react-router';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { Card, LinkButton, Note, PageHeader } from '@/ui';
import styles from './legal.module.css';

/** 문의 이메일 (스토어 등록정보·심사 정보와 같은 주소) */
export const SUPPORT_EMAIL = 'amatacop@gmail.com';

function MailLink() {
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.inline}>
      {SUPPORT_EMAIL}
    </a>
  );
}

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
            <p>문의: <MailLink /> (<Link to="/support" className={styles.inline}>고객 지원</Link>)</p>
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
            <p>기록은 먼저 이 기기에 저장돼요. 앱에서는 앱 안의 저장소를 쓰고, 휴대폰 브라우저의 기록과는 따로예요.</p>
            <ul>
              <li>IndexedDB: 여행(일정, 장소, 방문 기록, 감상, 준비물, 경비), 사진 파일, 사진 정보(촬영 시각·위치 등), 프로필(이름·사진), 공유 일정, 설정 값.</li>
              <li>localStorage: 화면 보기 방식, 서체·배경 같은 화면 설정, 쓰던 글과 저장 중인 변경의 임시 기록, 로그인 상태(로그인한 경우) 같은 값.</li>
              <li>로그인에 쓰는 값(localStorage): 로그인을 마치고 돌아갈 화면 주소(30분 동안), 첫 실행 로그인 화면에서 ‘나중에 할게요’를 골랐는지, 로그인하는 동안 쓰는 확인 값(로그인을 마치면 지워요).</li>
              <li>앱은 로그인 창을 연 시각을 앱 안의 작은 파일에 남겼다가 로그인이 끝나면 지워요. 로그인 창이 열린 사이 앱이 다시 시작돼도 로그인을 이어 가려고 써요.</li>
              <li>sessionStorage: 이번 방문에만 쓰는 값(화면 테마 선택, 화면 새로고침 표시 등). 탭을 닫으면 사라져요.</li>
            </ul>
            <p>설정 › 권한에서 위치 허용을 요청하면 권한을 확인하려고 지금 위치를 한 번 읽을 수 있어요. 위치 값은 저장하거나 보내지 않아요. Android 앱은 위치 권한을 요청하지 않아요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-server">
            <h2 id="p-server">2. 서버로 수집하는 정보</h2>
            <p>로그인, 클라우드 동기화, 일정 공유에는 Supabase 서버(서울 지역)를 써요. 서버와는 암호화한 연결(HTTPS)로 주고받아요. 광고나 추적용 도구는 쓰지 않아요.</p>
            <p>로그인하지 않으면 여행 기록을 서버에 올리지 않아요.</p>
            <h3>계정</h3>
            <ul>
              <li>카카오, 구글, Apple 계정으로만 로그인해요. TripDiary는 비밀번호를 받거나 저장하지 않아요.</li>
              <li>카카오로 로그인하면 카카오에서 닉네임, 이메일, (동의한 경우) 프로필 사진을 받아요. 구글로 로그인하면 이메일과 이름·프로필 사진을, Apple로 로그인하면 이메일(이메일 가리기를 고르면 Apple이 만든 전달용 주소)과 처음 로그인할 때의 이름을 받아요.</li>
              <li>받은 프로필 정보(닉네임·이름, 프로필 사진 주소, 제공자의 사용자 식별값, 이메일)는 로그인 서버(Supabase)가 계정과 함께 보관해요. 회원탈퇴하면 지워요.</li>
              <li>앱 화면은 이 중 이메일, 로그인한 계정 종류, 계정 식별값만 읽어요. 화면에 보이는 이름은 이 기기의 프로필 이름이고, 제공자에게서 받은 이름이나 사진은 보여 주지 않아요.</li>
              <li>Apple이 처음 로그인할 때 이름을 주면 그 이름을 계정 정보에 저장해요.</li>
              <li>쓰는 목적: 로그인, 여행 동기화, 일정 공유, 신고와 차단.</li>
            </ul>
            <h3>여행 동기화</h3>
            <ul>
              <li>로그인하면 동기화가 저절로 켜지고, 이 기기에 있던 여행도 올라가요(샘플 여행 제외). 설정 › 계정·보안에서 끌 수 있어요.</li>
              <li>올라가는 정보: 여행 이름, 날짜, 시간대, 여행지(도시·나라·좌표), 동행 유형과 동행자 이름, 여행 스타일, 예산, 숙소, 장소(이름·주소·좌표·메모·링크·영업시간·예약 시각·번역), 일정, 방문 기록, 날짜별 감상, 준비물, 경비(낸 사람과 나눈 사람 이름 포함). 공유 일정을 복사해 만든 여행이면 원본의 제목과 작성자 이름도 올라가요.</li>
              <li>사진으로 여행이나 방문 기록을 만들면, 사진에서 정한 날짜와 시각, 머문 곳 이름, 사진 위치로 고른 도시와 그 도시의 좌표가 여행에 담겨 올라가요. 사진에 담긴 GPS 좌표 자체는 올리지 않아요.</li>
              <li>올라가지 않는 정보: 사진 파일, 사진 정보(촬영 위치, 기기 이름, 사진 메모 등), 프로필 이름과 사진, 설정 값. 여행에는 대표 이미지 등으로 고른 사진의 식별값이 담길 수 있어요.</li>
              <li>이 기기를 다른 계정과 동기화한 적이 있으면, 새 계정에는 먼저 묻고 올려요.</li>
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
              <li>같이 편집하는 여행을 열어 두면, 지금 보고 있는지와 어느 칸을 고치고 있는지가 실시간으로 다른 멤버에게 보여요. 이 표시는 저장하지 않아요.</li>
              <li>이메일로 초대하면 메일을 보내지 않고, 초대한 주소를 서버에 보관해 그 주소로 로그인한 사람에게만 초대를 보여 줘요. 상대가 받거나 거절하면, 또는 소유자가 초대를 끄거나 그 멤버를 빼거나 여행을 지우면 주소를 지워요.</li>
              <li>편집 링크를 가진 사람은 로그인하면 여행 이름과 소유자 닉네임을 볼 수 있어요. 링크는 7일 동안 10번까지 쓸 수 있고, 소유자가 언제든 끌 수 있어요.</li>
              <li>멤버가 나가거나 빠져도, 소유자가 여행을 지우거나 회원탈퇴해도, 그동안 멤버 기기에 내려받은 내용은 그 기기에 사본으로 남아요.</li>
            </ul>
            <h3>신고와 차단</h3>
            <ul>
              <li>신고(로그인 필요): 신고한 계정, 일정, 신고 사유, 시각을 저장해요. 검토는 서버 관리 화면에서 해요.</li>
              <li>차단: 이 기기에 저장해요. 로그인한 상태면 내 계정, 차단한 작성자의 계정 식별값과 이름, 시각을 서버에도 저장해요.</li>
            </ul>
            <h3>접속 정보</h3>
            <p>화면을 열거나 서버를 부를 때 IP 주소와 브라우저 정보 같은 접속 정보가 웹 호스팅(Vercel)과 Supabase에 전달돼요.</p>
          </section>
          <section className={styles.section} aria-labelledby="p-exif">
            <h2 id="p-exif">3. 사진 정보(EXIF) 처리</h2>
            <ul>
              <li>사진을 일정에 연결하기 위해 촬영 시각과 시간대, 위치(GPS, 있을 때만), 기기 이름(카메라·휴대폰 기종)을 이 기기 안에서 읽어요. 필요한 값은 이 기기에 저장해요.</li>
              <li>사진 파일과 사진 정보는 서버에 올리지 않아요. 다만 사진으로 만든 여행 내용은 동기화되고(2번), 사진 위치를 지도에 표시하면 지도 서비스에 그 주변 지도를 요청해요(4번).</li>
              <li>파일 수정일이나 기기의 현재 위치는 쓰지 않아요.</li>
              <li>카메라 확인하기로 고른 사진 1장은 시간·위치 기록 여부만 보고 저장하지 않아요.</li>
              <li>일정을 공유할 때 사진과 사진 정보는 올리지 않아요. 일정에 있는 장소의 좌표는 공유돼요.</li>
              <li>직접 내려받는 백업 파일에는 사진 정보(촬영 위치 포함)가 들어가요. 파일을 다른 사람에게 보낼 때는 확인해 주세요.</li>
              <li>Android 앱은 고른 사진의 촬영 위치를 읽으려고 사진 접근 권한과 사진 위치 권한을 요청해요. 사진 보관함을 목록으로 읽거나 훑지 않아요. 거절해도 사진은 넣을 수 있고, 촬영 위치가 빠질 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-third">
            <h2 id="p-third">4. 바깥 서비스로 가는 정보</h2>
            <p>아래 기능을 쓰면 해당 서비스로 정보가 가요. IP 주소와 브라우저 정보도 함께 전달돼요. <Todo>운영 중인 서비스 확인 필요</Todo></p>
            <ul>
              <li>지도: 지도를 보여 줄 때 OpenStreetMap(구글 지도를 켠 경우 Google)에 보고 있는 지역의 지도를 요청해요. 다이어리 지도에 사진 위치를 표시하면 그 주변 지역이 요청에 드러나요.</li>
              <li>장소 검색: 장소를 검색하면 검색어와 여행지 주변 위치가 OpenStreetMap(Nominatim)으로 가요. 구글 지도를 켠 경우에는 Google로 가고, 고른 장소의 정보도 Google에 요청해요.</li>
              <li>로그인: 카카오·구글·Apple로 로그인하면 그 회사의 로그인 화면이 열려요. 그 화면에서 입력한 정보는 그 회사가 처리하고, 동의한 프로필 정보만 TripDiary 로그인 서버로 와요(2번).</li>
              <li>항공편 조회(켠 경우): 편명과 출발 날짜가 TripDiary 서버(Vercel)를 거쳐 항공 정보 서비스(AeroDataBox, RapidAPI)로 가요.</li>
              <li>번역·지도 링크: 번역 사이트(Papago, Google 번역)나 구글 지도 링크를 누르면 번역할 글이나 장소 이름이 주소에 담겨 그 서비스로 가요.</li>
              <li>처리 위탁과 국외 이전: <Todo>법률 검토 후 작성</Todo></li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-retention">
            <h2 id="p-retention">5. 보관과 삭제</h2>
            <ul>
              <li>이 기기의 기록은 지우기 전까지 남아요. 브라우저의 사이트 데이터를 지우거나 앱을 삭제하면 사라질 수 있어요.</li>
              <li>설정 › 화면·데이터의 ‘빈 여행장으로 초기화’는 이 기기의 여행·사진·설정을 지워요. 로그인 상태와 일부 임시 저장 값은 남아요. 로그인해 동기화하는 중에 초기화하면 이미 올린 여행도 클라우드에서 삭제될 수 있어요.</li>
              <li>여행을 지우고 동기화하면 클라우드의 여행 내용을 비우고, 다른 기기에 알리기 위한 삭제 표시(여행 식별값과 시각)를 남겨요.</li>
              <li>같이 편집: 끝난 이메일 초대(받음·거절·끔)는 주소를 비우고, 초대한 시각과 여행만 여행이 클라우드에서 지워질 때까지 남아요. 멤버가 나가거나 빠지면 멤버 기록을 지워요.</li>
              <li>공유를 멈추면 서버의 공유 일정과 그 일정의 신고·복사 기록을 지워요. 로그인한 상태에서 차단을 풀면 서버의 차단 기록을 지워요.</li>
              <li>설정 › 계정·보안에서 회원탈퇴를 하면 클라우드의 계정, 여행, 공유 일정, 신고·차단·복사 기록(다른 사람이 나를 차단한 기록 포함), 프로필을 지워요.</li>
              <li>회원탈퇴를 해도 이 기기의 기록은 남아요. 다른 사람이 이미 복사해 간 일정(원본 제목과 작성자 이름 포함)은 그 사람의 기록에 남아요.</li>
              <li>계정과 클라우드 기록의 보관 기간: <Todo /></li>
              <li>접속 기록과 서버 백업의 보관 기간: <Todo /></li>
              <li>앱을 지웠어도 <Link to="/account-deletion" className={styles.inline}>계정 삭제 안내</Link>를 보고 웹에서 계정을 지울 수 있어요.</li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-rights">
            <h2 id="p-rights">6. 이용자의 선택</h2>
            <ul>
              <li>로그인하지 않고도 여행을 기록할 수 있어요.</li>
              <li>설정 › 계정·보안에서 클라우드 동기화를 끄거나 기록을 내려받을 수 있어요. 동기화를 꺼도 이미 올린 기록은 남아요.</li>
              <li>설정 › 화면·데이터에서 이 기기의 여행·사진·설정을 지울 수 있어요. 지우기 전에 5번을 확인해 주세요.</li>
              <li>공유는 언제든 멈출 수 있어요.</li>
              <li>개인정보의 열람·정정·삭제: 앱의 설정에서 직접 하거나 <MailLink />로 요청해요.</li>
              <li>만 14세 미만 이용자의 개인정보 처리: <Todo /></li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="p-contact">
            <h2 id="p-contact">7. 문의</h2>
            <ul>
              <li>운영자(개발자) 이름: <Todo /></li>
              <li>개인정보 관련 문의: <MailLink /></li>
              <li>시행일: <Todo /></li>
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
              <li>요청을 처리하는 기간: <Todo /></li>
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
              <li>휴대폰 앱이나 브라우저에 저장된 여행과 사진. 사진 파일은 서버에 올리지 않아 기기에만 있어요.</li>
              <li>삭제하려고 로그인한 브라우저에도 클라우드의 여행이 내려와 남을 수 있어요. 함께 쓰는 기기라면 탈퇴를 마친 뒤 설정 › 화면·데이터의 ‘빈 여행장으로 초기화’로 지워 주세요.</li>
              <li>다른 사람이 이미 복사해 간 일정(원본 제목과 작성자 이름 포함)</li>
              <li>내가 만든 여행을 같이 편집하던 멤버의 기기에 남은 사본. 내가 멤버로 참여했던 여행은 소유자의 여행이라 남아요(내가 마지막으로 고친 사람 표시는 지워요).</li>
              <li>접속 기록과 서버 백업의 보관 기간: <Todo /></li>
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
              <li>로그인은 카카오·구글·Apple 계정으로 해요. 로그인하지 않아도 이 기기에서 여행을 기록할 수 있어요.</li>
              <li>사진은 기기에만 저장되고 서버로 올라가지 않아요. 다른 기기에서 보려면 각 기기에 사진을 넣어 주세요.</li>
              <li>함께 편집은 여행 계획 화면의 ‘함께 편집’에서 편집 링크를 보내거나 이메일로 초대해요.</li>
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

/** /terms · /privacy(법률 검토 전 초안) · /account-deletion · /support */
export default function LegalPage() {
  const path = useLocation().pathname.replace(/\/+$/, '');
  if (path === '/account-deletion') return <AccountDeletion />;
  if (path === '/support') return <Support />;
  return path === '/privacy' ? <Privacy /> : <Terms />;
}
