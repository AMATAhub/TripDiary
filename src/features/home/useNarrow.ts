import { useEffect, useState } from 'react';

const NARROW_QUERY = '(max-width: 767px)';

/** 폰 너비(767px 이하)인지 */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.(NARROW_QUERY).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(NARROW_QUERY);
    if (!media) return;
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}
