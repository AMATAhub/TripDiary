/** 앱 껍데기의 한국어 문구. 화면 코드에 문구를 직접 쓰지 않고 여기서 가져와요. */
export const copy = {
  loading: {
    title: '여행 기록을 여는 중이에요',
    previewHost: (host: string) => `미리보기 주소: ${host}`,
  },
  offline: {
    title: '인터넷에 연결되지 않았어요',
    body: '처음 열 때는 인터넷이 필요해요. 연결을 확인하고 다시 시도해 주세요.',
    retry: '다시 시도',
  },
  error: {
    title: '화면을 열지 못했어요',
    body: '잠시 뒤 다시 시도해 주세요.',
    retry: '다시 시도',
  },
  boot: {
    title: '앱을 시작하지 못했어요',
    details: '자세히',
    restart: '다시 시작',
  },
  photoSheet: {
    title: '사진 위치로 여행 길을 그려요',
    body: '사진을 고를 때 찍은 곳 정보도 함께 가져오려면 사진 권한이 필요해요. 고른 사진의 촬영 위치만 쓰고, 지금 내 위치는 읽지 않아요.',
    allow: '허용하기',
    later: '나중에',
  },
  photoDenied: {
    title: '괜찮아요. 사진은 그대로 넣을 수 있어요. 다만 찍은 곳 정보는 빠져요.',
    body: '나중에 휴대폰 설정 > 애플리케이션 > TripDiary > 권한에서 켤 수 있어요.',
    ok: '확인',
    openSettings: '설정 열기',
  },
  /** 옛 웹 번들이 로그인 화면으로 직접 이동할 때만 보여요(새 웹은 시스템 인증 창으로 열어요) */
  signInNotice: {
    title: '로그인 화면을 앱 안에서 열 수 없었어요',
    body: '앱을 최신 버전으로 업데이트한 뒤 다시 시도해 주세요.',
    ok: '확인',
  },
} as const;
