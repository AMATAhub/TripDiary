import type { ComponentType, ReactNode } from 'react';
import type { Skin, UiPartId } from './registry';
import { useSkin } from './store';

/**
 * 같은 자리의 두 디자인을 고른 값대로 그려요. 두 컴포넌트는 같은 props를 받아요.
 *
 *   export const NextTripCard = skinned('home.next', { classic: NextTripCardClassic, tripi: NextTripCardTripi });
 *
 * 한쪽을 지우고 싶으면 registry에서 줄을 빼고, 남길 컴포넌트를 바로 쓰면 돼요.
 */
export function skinned<P extends object>(id: UiPartId, skins: Record<Skin, ComponentType<P>>): ComponentType<P> {
  function SkinnedPart(props: P) {
    const Component = skins[useSkin(id)];
    return <Component {...props} />;
  }
  SkinnedPart.displayName = `Skinned(${id})`;
  return SkinnedPart;
}

/** 고른 디자인일 때만 children을 그려요 (작은 조각에 써요) */
export function SkinOnly({ part, skin, children }: { part: UiPartId; skin: Skin; children: ReactNode }) {
  return useSkin(part) === skin ? <>{children}</> : null;
}

/** 옛 디자인에 해당 조각이 없을 때 쓰는 빈 조각 */
export function Nothing(): null {
  return null;
}
