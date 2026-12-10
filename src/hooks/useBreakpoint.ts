import { useEffect, useState } from 'react';
import {
  MOBILE_MAX_WIDTH,
  TABLET_MAX_WIDTH,
  type ViewportTier,
} from '../lib/breakpoint';

export interface BreakpointState {
  tier: ViewportTier;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isCompact: boolean;
  isTouch: boolean;
}

const MOBILE_QUERY = `(max-width: ${MOBILE_MAX_WIDTH}px)`;
const TABLET_QUERY = `(max-width: ${TABLET_MAX_WIDTH}px)`;
const TOUCH_QUERY = '(hover: none), (pointer: coarse)';

function readState(): BreakpointState {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return {
      tier: 'desktop',
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isCompact: false,
      isTouch: false,
    };
  }
  const mobile = window.matchMedia(MOBILE_QUERY).matches;
  const underDesktop = window.matchMedia(TABLET_QUERY).matches;
  const tier: ViewportTier = mobile ? 'mobile' : underDesktop ? 'tablet' : 'desktop';
  const isTouch = window.matchMedia(TOUCH_QUERY).matches;
  return {
    tier,
    isMobile: tier === 'mobile',
    isTablet: tier === 'tablet',
    isDesktop: tier === 'desktop',
    isCompact: tier !== 'desktop',
    isTouch,
  };
}

function subscribeMql(mql: MediaQueryList, onChange: () => void): () => void {
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}

/** Reactive viewport tier and pointer capability hook. */
export function useBreakpoint(): BreakpointState {
  const [state, setState] = useState<BreakpointState>(readState);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mqlMobile = window.matchMedia(MOBILE_QUERY);
    const mqlTablet = window.matchMedia(TABLET_QUERY);
    const mqlTouch = window.matchMedia(TOUCH_QUERY);

    const update = () => setState(readState());
    update();

    const unsubMobile = subscribeMql(mqlMobile, update);
    const unsubTablet = subscribeMql(mqlTablet, update);
    const unsubTouch = subscribeMql(mqlTouch, update);
    return () => {
      unsubMobile();
      unsubTablet();
      unsubTouch();
    };
  }, []);

  return state;
}
