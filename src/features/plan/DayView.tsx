import { skinned } from '@/parts';
import { DayBlocks } from './DayBlocks';
import { DayTimeline } from './DayTimeline';

/** 날짜별 일정의 하루 칸: 옛 디자인은 줄 목록, 새 디자인은 블록(조각 plan.day) */
export const DayView = skinned('plan.day', { classic: DayTimeline, tripi: DayBlocks });
