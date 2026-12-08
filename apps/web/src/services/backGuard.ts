import { useEffect, useRef } from 'react';

// While a live class is on, the phone's Back button must not close it by accident. The page keeps one extra history
// step; pressing Back uses up that step and calls onBack, where the person is asked what they want. The class stays on.
export function useBackGuard(active: boolean, onBack: () => void): void {
  const handler = useRef(onBack);
  handler.current = onBack;
  useEffect(() => {
    if (!active) return undefined;
    try { window.history.pushState({ authalyGuard: true }, ''); } catch { return undefined; }
    const onPop = () => {
      try { window.history.pushState({ authalyGuard: true }, ''); } catch { /* the class still stays on */ }
      handler.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // Take the extra step away again so Back works normally after the class.
      try { if ((window.history.state as { authalyGuard?: boolean } | null)?.authalyGuard) window.history.back(); } catch { /* nothing to undo */ }
    };
  }, [active]);
}
