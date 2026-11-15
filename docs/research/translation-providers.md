# 번역 API 비교 (TripDiary)

- 조사일: 2026-11-15
- 범위: 공식 페이지(벤더 가격표·문서·약관)만 근거로 함. 공식 페이지를 열지 못한 항목은 "확인하지 못한 것"에 적고 추정하지 않음.
- 표기: ★ = 공식 페이지를 직접 읽지 못해 검색 요약(공식 도메인 검색 결과) 또는 일반 지식에 기대 추정한 내용. 실제 가입 전 반드시 원문 확인.
- 접근 실패가 많았음 (아래 "확인하지 못한 것" 참고). 특히 DeepL 가격·언어표, Papago 가격표, Google 가격표 본문은 직접 읽지 못함.

## 1. 비교표

| 항목 | DeepL API (Free / Pro) | Naver Papago (NCP) | Google Cloud Translation (Basic v2 / Advanced v3) | Azure Translator (F0 / S1) |
| --- | --- | --- | --- | --- |
| 무료 한도 | Free: API 기준 월 500,000자 ★ (지원 페이지 검색 요약, 원문 403). 참고로 deepl.com/pro-api 표에는 "Free 50,000 characters per user/month"가 있으나 이는 번역 웹/앱 기준으로 보임 | 무료 한도 **확인 못함** | Basic·Advanced 합산 월 500,000자 무료 ★ (공식 가격 페이지 검색 요약, 본문 잘림). 생성형 LLM 사용량은 제외 ★ | F0: 월 200만자(표준 번역 + 커스텀 번역 학습 합산) — azure.microsoft.com/pricing 본문에서 직접 확인 |
| 이후 가격 | Pro API 가격 **공식 확인 못함**. 제3자 사이트 요약은 "$25/백만자 + 월 $5.49" 등으로 제각각 ★ (신뢰 불가) | 과금 단위 "백만 자당", VAT 별도로 명시 (ncloud 제품 페이지 검색 요약 ★). **단가 확인 못함** (표 셀 비어 있음) | Basic·Advanced 백만 자당 $20 (500k~10억자 구간) ★ (검색 요약: 공식 페이지 인용). 10억자 초과는 영업 문의 ★ | S1 단가 **확인 못함** (페이지에서 "$- per million characters"로 잘림). NMT는 원문 글자 수 기준 과금 (learn.microsoft.com 개요 문서 직접 확인) |
| 가입 조건 (카드·사업자) | 카드 필요 여부 **확인 못함**. 공식 페이지는 결제 수단으로 카드·SEPA·송장 안내만 확인 (deepl.com/pro-api). 사업자 조건 없음으로 보이나 미확인 | NAVER Cloud Platform 계정 필요. 결제 수단·사업자 요구 **확인 못함** | 결제 계정(Billing account) 연결 필요 여부: 가격 페이지 본문 미확인 ★ (일반적으로 필요). 카드 여부 미확인 | F0 카드 요구 여부 **확인 못함** (페이지에 미기재) |
| 지원 언어 (한국어 ↔ 목표) | 공식 언어표 동적 렌더링으로 **확인 못함**. 한국어 원문 지원 여부 미확인 (★ 일반 지식으로는 지원, 태국어·베트남어 미지원 가능성 있음 — 검증 필요) | 공식 스펙 페이지 표 항목에 "Korean, English, and Japanese"로만 읽힘. 전체 목록 **확인 못함** (fr/it/es/th/vi/zh 지원 여부 미확인) | 전체 언어 목록 **본문 확인 못함**. 일반적으로 ko·ja·en·fr·it·es·th·vi·zh 지원 ★ | 공식 개요: 100개 이상 언어·방언 (learn.microsoft.com 직접 확인). 개별 언어 표는 404로 확인 못함 |
| 데이터 보관·학습 사용 | Pro: "일시적으로 필요한 만큼만 저장", "DeepL AI 모델 학습에 사용하지 않음" (deepl.com/pro-api FAQ 직접 확인). **Free API 조건 확인 못함** (지원 페이지 403) | "Papago Translation API는 사용자의 원문 데이터를 저장하거나 학습 데이터로 활용하지 않음" (api.ncloud-docs.com 직접 확인) | "Google은 Cloud Translation API 서비스 제공 외 목적으로 콘텐츠를 사용하지 않음", "번역 콘텐츠를 학습에 사용하지 않음", 요청 텍스트는 번역을 위해 메모리에 잠시 보관 (docs.cloud.google.com/translate/data-usage 직접 확인; 리디렉션 후 확인). 글로벌 엔드포인트는 리전 고정 불가 | 일반 데이터 정책 **확인 못함** (overview 문서에 미기재) |
| 표시 의무 (출처 표기) | **확인 못함** (API 약관·표시 가이드 미접근) | **확인 못함** | 출처 표기 "보통 필요" (FAQ 직접 확인: "Usually, yes"). 사후 편집(post-edit)한 결과는 불필요 (FAQ 직접 확인). 문구 예: "Translated by Google" ★ | **확인 못함** |
| 서버 프록시 필요 | 예 (API 키 노출 금지 — 공통 권장) | 예 (NCP API 키/Client Secret 노출 금지) | 예 (API 키 또는 서비스 계정 노출 금지) | 예 (구독 키 노출 금지) |

## 2. 항목별 메모

**DeepL**
- deepl.com/pro-api 본문: 표 항목 "Characters (per user/month)" Free 50,000. 이 값이 API Free(월 50만자 ★)와 다른 값인지 확인 필요.
- Pro 구독자 데이터 정책은 직접 확인함 (일시 저장 후 삭제, 학습 미사용). Free API 정책은 미확인이라 "Free 플랜은 학습 미사용"이라고 가정하면 안 됨.
- 무료 API 카드 요구·Pro API 단가는 공식 원문 없이 결론 내리지 않음.

**Papago**
- NCP 가격은 "백만 자당, VAT 별도"라는 구조만 확인. 실제 단가와 무료 쿼터는 콘솔(요금 계산기 ncloud.com/charge/calc)에서 확인 필요.
- 데이터 정책(저장·학습 미사용)은 공식 문서로 확인되어 개인정보 관점에서 강점.
- 언어 범위가 가장 큰 공백. 한↔일·영 중심이면 한국 로컬 장소명 번역 품질은 좋을 수 있으나 태국어·베트남어·프랑스어 등 요구 언어 지원을 콘솔/스펙에서 반드시 확인.
- 요청당 한도: 언어 감지 5,000자 (직접 확인). 번역 요청 한도는 수치 미확인.

**Google**
- 데이터 정책은 공식 문서(data-usage, FAQ)에서 직접 확인. 학습 미사용·서비스 목적 외 미사용이 명시되어 가장 명확.
- 무료 500,000자·$20/M 단가는 공식 가격 페이지를 인용한 검색 요약 ★. 본문 재확인 필요.
- 공백·HTML 태그도 과금 대상 ★ (검색 요약).

**Azure**
- F0 월 200만자 무료는 공식 가격 페이지 직접 확인 (단, 번역 + 커스텀 학습 합산 표기).
- 학습·보관 정책과 S1 단가는 미확인이라 채택 전 확인 필요.
- NMT 요청당 제한: 배열 요소 1,000개, 요소당 50,000자 (learn.microsoft.com 직접 확인). 2026-06-06 API 버전이 최신 GA이며 v3.0과 호환되지 않는 breaking change 있음 (직접 확인).

## 3. 추천

TripDiary의 사용량(월 5만~50만 자 수준, 건당 300자 미만)은 Google Basic v2의 무료 500,000자 안에 들어감 ★.

1. **1순위: Google Cloud Translation Basic v2.** 무료 한도가 사용량을 충분히 덮고, 데이터 정책(학습 미사용, 목적 외 미사용)을 공식 문서에서 직접 확인함. 결제 계정 연결이 필요할 가능성이 높으므로 가입 전 확인 필요 ★. 출처 표기 의무는 "보통 필요"이므로 결과 옆에 표기 또는 UI 문구 필요 여부를 원문에서 확인.
2. **2순위(무료 여유): Azure Translator F0.** 월 200만 자로 한도가 넉넉하나, 데이터 정책·카드 요구·지원 언어를 확인한 뒤 채택할 것.
3. **보류: DeepL.** 품질이 좋다고 알려져 있으나 API Free 조건·Pro 단가·언어표를 공식 원문으로 확인하지 못함. 번역 품질 비교 테스트 용도로만 권장.
4. **보류: Papago.** 한국어 특화 품질 기대가 있으나 언어 범위와 단가를 확인하지 못함. 요구 언어(특히 태국어·베트남어)가 지원되는지 콘솔에서 확인 후 결정.

서버 프록시 구조는 공통으로 필요: Vercel Serverless Function이 번역 API를 호출하고, 클라이언트는 자체 엔드포인트만 호출. 캐싱(동일 문장 재번역 방지)을 넣으면 비용을 더 줄일 수 있음.

## 4. 사용자(소유자)가 해야 할 일 (Google 기준 예시)

1. Google Cloud 계정 생성, 프로젝트 생성, 결제 계정 연결 (필요 여부는 가입 화면에서 확인).
2. Cloud Translation API 사용 설정(Enable).
3. 서비스 계정 또는 API 키 생성. API 키는 "Cloud Translation API만" 허용하도록 제한.
4. 키 값은 채팅에 붙여넣지 말 것. 연결 단계에서 Claude가 보안 입력 폼(credential form)을 띄우면 그곳에만 입력하고, 값은 Vercel 프로젝트의 서버 환경 변수로만 저장 (클라이언트 번들에 노출 금지, `NEXT_PUBLIC_` 접두사 사용 금지).
5. 무료 한도 초과 알림(예산 알림) 설정.

## 5. 확인하지 못한 것

- DeepL 공식 가격 페이지(developers.deepl.com/docs/getting-started/your-api-access, deepl.com/en/pricing): 404 또는 API 가격 미표시.
- DeepL 지원 언어표(developers.deepl.com/docs/getting-started/supported-languages): 동적 렌더링으로 비어 있음.
- DeepL 지원 문서 (support.deepl.com 360021200939, 360020685720): 403 Forbidden. Free API 한도·카드 요구·과금 방식 원문 미확인.
- Papago 공식 가격표(ncloud.com/product/aiService/papagoTranslation, guide.ncloud-docs.com 스펙 페이지): 가격 셀 비어 있음 또는 잘림. 단가·무료 쿼터·전체 언어 목록 미확인.
- Google 가격 페이지 본문(cloud.google.com/translate/pricing): 잘림. 무료 한도·단가는 검색 요약(★)에만 의존.
- Google 언어 목록: 미확인.
- Azure 언어 지원 표(learn.microsoft.com/.../language-support): 404.
- Azure S1 단가, Azure 데이터 정책, Azure 카드 요구: 미확인.
- 4개 제공자 모두 출처 표기(attribution) 의무의 정확한 문구: DeepL·Papago·Azure 미확인.
- 오늘(2026-11-15) 기준 가격·무료 한도는 바뀔 수 있으므로 가입 전 각 공식 페이지 재확인 필요.
