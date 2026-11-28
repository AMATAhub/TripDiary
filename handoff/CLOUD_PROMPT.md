# 클라우드 세션 프롬프트 (아래 구분선 안을 그대로 붙여 넣어요)

---

로컬 폴더(깃 없이 zip으로 받아 고친 것)에서 한 작업을 이 저장소에 옮겨 줘. 답변과 문서는 한국어 해요체로 써 줘.

**자료 위치**: 브랜치 `handoff/local-2026-11-28`의 `handoff/` 폴더
- `handoff/HANDOFF.md` — 무엇이 왜 바뀌었는지(먼저 끝까지 읽어 줘)
- `handoff/local-changes.patch` — 글자 파일 전부의 깃 패치(원본 blob 해시 포함)
- `handoff/images-1.zip`, `handoff/images-2.zip` — 새 이미지 154장(`public/img/places/*.jpg`)
- `handoff/text-files.zip` — 패치가 안 맞을 때 쓰는 글자 파일 예비본
- `handoff/manifest.json` — 추가·수정·삭제·이미지 목록

**원본 기준**: 2026-11-26 20:18(한국 시간)쯤 main에서 받은 zip이에요. 패치의 `index` 줄 원본 해시로 기준 커밋을 찾을 수 있어요.

**할 일**
1. `CLAUDE.md`와 `docs/PLATFORMS.md`를 먼저 읽고 따라 줘(최신 main에서 새 브랜치, 공용 계약은 추가만, 운영 배포는 main 커밋으로만).
2. 최신 main에서 작업 브랜치를 새로 만들어 줘. 예: `feat/local-handoff-2026-11-28`. `handoff/` 브랜치는 자료만 가져오고 그 위에서 작업하지 않아요.
3. 자료 브랜치에서 `handoff/` 폴더를 가져와서(`git checkout origin/handoff/local-2026-11-28 -- handoff`) 적용해 줘:
   - `git apply --3way --whitespace=nowarn handoff/local-changes.patch`
   - 충돌이 나면 `HANDOFF.md`의 의도대로 풀어 줘. main이 같은 곳을 고쳤으면 둘 다 살리는 쪽으로. 풀기 어려운 곳은 멈추고 나에게 물어 줘.
   - 패치가 아예 안 맞으면(기준이 너무 다르면) 그 이유를 알려 주고, `text-files.zip`으로 덮어쓸지 먼저 물어 줘.
   - 이미지: `images-1.zip`, `images-2.zip`을 저장소 루트에 풀어 줘(`public/img/places/`에 들어가요).
   - 삭제 대상(`manifest.json`의 `deleted`)이 정말 지워졌는지 확인해 줘.
4. 적용이 끝나면 `handoff/` 폴더는 작업 브랜치에서 빼 줘(커밋하지 않기).
5. `.env.local`이나 키를 만들거나 커밋하지 마. 키는 Vercel 환경 변수로 사람이 넣어요.
6. 검증:
   - `npm ci` → `npm run verify`
   - e2e는 키를 비운 채로: `VITE_GOOGLE_MAPS_API_KEY=' ' VITE_GOOGLE_MAPS_MAP_ID=' ' VITE_FLIGHT_API_KEY=' ' npm run e2e`
   - 로컬 마지막 결과는 e2e 1404 통과·실패 0, 유닛 1172 통과예요. 실패가 나오면 고치기 전에 원인(패치 적용 문제인지, main과의 차이인지, 부하에 흔들리는 검사인지)을 먼저 알려 줘. 홈 LCP 검사(P1)는 병렬 실행에서 가끔 흔들려요.
7. `docs/PLATFORMS.md` 정리:
   - §5 "진행 중 작업"의 로컬 작업 줄들(준비물·경비·구글 지도·탭 닫기 복구)은 PR이 main에 합쳐질 때 지우고, §6 변경 기록에 날짜·커밋·바뀐 것·다른 쪽이 할 일을 남겨 줘(커밋 해시는 합친 뒤에 채워도 돼요).
8. 커밋은 영역별로 나눠 줘(예: 데이터 계약·저장, 여행 계획, 다이어리·경비·준비물, 홈, 탐색, 지도·샘플 장소, 테스트). 커밋 메시지에 바꾼 공용 계약을 적어 줘.
9. PR을 열고 본문에 요약(`HANDOFF.md` 5번 기준), 공용 계약 변경(4번), 필요한 환경 변수(6번), 테스트 결과를 적어 줘. 합치지는 말고 나에게 알려 줘.

**주의**
- 설치·추가·삭제가 이 목록 밖에서 필요해지면 먼저 예/아니오로 물어봐 줘.
- 같이 편집(협업) 작업은 이번 범위가 아니에요.

---
