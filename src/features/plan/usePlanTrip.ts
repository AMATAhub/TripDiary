import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useNow, useTrips } from '@/data/hooks';
import { type LocalDate, isValidDate } from '@/domain/date';
import { selectHome } from '@/domain/trip';
import type { Trip } from '@/domain/types';

/**
 * 어느 여행을 보여 줄지: `?trip=<id>` → 여행 중 → 다음 여행 → 최근 여행 → 보관한 여행.
 * `?date=YYYY-MM-DD`는 여행 기간 안일 때만 써요.
 */
export function usePlanTrip() {
  const [params, setParams] = useSearchParams();
  const trips = useTrips();
  const now = useNow();
  const queryId = params.get('trip');
  const queryDate = params.get('date');

  const requested = queryId ? trips.find((trip) => trip.id === queryId) : undefined;
  const fallback = useMemo<Trip | undefined>(() => {
    const home = selectHome(trips, now);
    return home.ongoing ?? home.next ?? home.past[0] ?? trips[0];
  }, [trips, now]);
  const trip = requested ?? fallback;
  const missingId = !!queryId && !requested;
  const date: LocalDate | null = trip && queryDate && isValidDate(queryDate) && queryDate >= trip.startDate && queryDate <= trip.endDate ? queryDate : null;

  const selectTrip = useCallback(
    (id: string) => {
      setParams({ trip: id }, { replace: true });
    },
    [setParams],
  );

  const selectDate = useCallback(
    (next: LocalDate | null) => {
      setParams(
        (current) => {
          const copy = new URLSearchParams(current);
          if (trip) copy.set('trip', trip.id);
          if (next) copy.set('date', next);
          else copy.delete('date');
          return copy;
        },
        { replace: true },
      );
    },
    [setParams, trip],
  );

  return { trips, trip, date, missingId, selectTrip, selectDate, now };
}
