/** 메신저 미리보기 그림(index.html의 og:image)은 전체 주소여야 해요. 배포마다 주소가 달라서 빌드할 때 정해요: 운영 주소 → 브랜치 주소 → 기본값. */
export function siteOrigin(env: Record<string, string | undefined>): string {
  const host = env.VERCEL_ENV === 'production' ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_BRANCH_URL;
  return host && /^[\w.-]+$/.test(host) ? `https://${host}` : 'https://tripdiary-ashy.vercel.app';
}
