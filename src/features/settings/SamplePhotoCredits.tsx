import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { samplePhotoList } from '@/platform/citySamples';
import { Icon } from '@/ui';
import styles from './settings.module.css';

type Credits = ReturnType<typeof samplePhotoList>;

/** 여행지 샘플 사진의 작가·라이선스·원본. 목록이 커서 펼칠 때만 불러요 */
export function SamplePhotoCredits() {
  const [credits, setCredits] = useState<Credits | 'failed' | null>(null);
  const load = () => {
    if (credits !== null && credits !== 'failed') return;
    void import('@/platform/citySamples').then(
      (module) => setCredits(module.samplePhotoList()),
      () => setCredits('failed'),
    );
  };
  return (
    <details className={styles.faq} onToggle={(event) => event.currentTarget.open && load()}>
      <summary>
        여행지 샘플 사진 출처
        <Icon icon={ChevronDown} size={16} />
      </summary>
      <p>사진이 없는 여행의 표지와 샘플 장소에 쓰는 사진이에요. 위키미디어 공용에서 받아 크기를 줄였어요.</p>
      {credits === null ? <p role="status">불러오는 중이에요.</p> : null}
      {credits === 'failed' ? <p role="alert">출처 목록을 불러오지 못했어요. 접었다가 다시 펼쳐 주세요.</p> : null}
      {Array.isArray(credits) ? (
        <ul className={styles.dialogList}>
          {credits.map(({ id, place, credit }) => (
            <li key={id}>
              {place} · {credit.author} ·{' '}
              {credit.licenseUrl ? (
                <a className={styles.link} href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">
                  {credit.license}
                </a>
              ) : (
                credit.license
              )}
              {credit.source ? (
                <>
                  {' '}
                  ·{' '}
                  <a className={styles.link} href={credit.source} target="_blank" rel="noopener noreferrer" aria-label={`${place} 사진 원본`}>
                    원본
                  </a>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
