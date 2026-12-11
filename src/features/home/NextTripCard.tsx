import { skinned } from '@/parts';
import { NextTripCardClassic } from './NextTripClassic';
import { NextTripCardTripi } from './NextTripTripi';

export { NEXT_MEDIA_SIZES } from './nextTripCommon';

/** ③ 다음 여행 카드: 옛 디자인/새 디자인을 고른 값대로 (src/parts, 조각 id home.next) */
export const NextTripCard = skinned('home.next', { classic: NextTripCardClassic, tripi: NextTripCardTripi });
