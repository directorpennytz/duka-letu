import { useCallback, useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';

interface TetheredLoginButtonProps {
  /** True when form inputs satisfy minimum validation and button should dock & submit normally. */
  isReady: boolean;
  /** True while authentication request is in flight. */
  loading: boolean;
  /** Button label when idle. */
  label: string;
  /** Button label / accessible label while loading. */
  loadingLabel: string;
  /** Called if the user clicks/taps while !isReady (e.g. mobile touch hint). */
  onIncompleteAttempt?: () => void;
  /** Optional custom icon when ready/idle (defaults to Lock). */
  showLockIcon?: boolean;
  /** Button HTML type. */
  type?: 'submit' | 'button';
  /** Optional click handler when type="button". */
  onClick?: () => void;
}

export function TetheredLoginButton({
  isReady,
  loading,
  label,
  loadingLabel,
  onIncompleteAttempt,
  showLockIcon = true,
  type = 'submit',
  onClick,
}: TetheredLoginButtonProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const lineRef = useRef<SVGLineElement | null>(null);
  const anchorRef = useRef<SVGCircleElement | null>(null);
  const socketRef = useRef<HTMLSpanElement | null>(null);

  const btnPosRef = useRef({ x: 0, y: 0 });
  const targetPosRef = useRef({ x: 0, y: 0 });
  const isReadyRef = useRef(isReady);
  const loadingRef = useRef(loading);
  const reducedMotionRef = useRef(false);
  const lastTouchDodgeAtRef = useRef(0);

  useEffect(() => {
    isReadyRef.current = isReady;
    loadingRef.current = loading;
    if (isReady || loading) {
      targetPosRef.current = { x: 0, y: 0 };
    }
  }, [isReady, loading]);

  const dodgeFromPoint = useCallback((clientX: number, clientY: number, forcePush = false) => {
    if (isReadyRef.current || loadingRef.current || reducedMotionRef.current) return;
    const btn = buttonRef.current;
    const dock = dockRef.current;
    if (!btn || !dock) return;

    const rect = btn.getBoundingClientRect();
    const btnCenterX = rect.left + rect.width / 2;
    const btnCenterY = rect.top + rect.height / 2;

    const distX = clientX - btnCenterX;
    const distY = clientY - btnCenterY;
    const distance = Math.hypot(distX, distY);

    if (forcePush || distance < 120) {
      let angle = Math.atan2(distY, distX);
      if (forcePush && distance < 18) {
        angle = Math.random() * Math.PI * 2;
      }
      const pushDistance = forcePush ? 96 : 100;
      const maxX = Math.min(115, Math.max(54, dock.clientWidth * 0.36));
      const maxY = 56;

      let nextX = targetPosRef.current.x - Math.cos(angle) * pushDistance;
      let nextY = targetPosRef.current.y - Math.sin(angle) * pushDistance;

      // Guarantee a noticeable hop to the opposite side on repeated taps/hovers near the edge
      if (
        forcePush &&
        Math.hypot(nextX - targetPosRef.current.x, nextY - targetPosRef.current.y) < 35
      ) {
        nextX = targetPosRef.current.x >= 0 ? -maxX * 0.85 : maxX * 0.85;
        nextY = targetPosRef.current.y >= 0 ? -maxY * 0.8 : maxY * 0.8;
      }

      targetPosRef.current = {
        x: Math.max(-maxX, Math.min(maxX, nextX)),
        y: Math.max(-maxY, Math.min(maxY, nextY)),
      };
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    let rafId = 0;

    const updateVisuals = () => {
      const btn = buttonRef.current;
      const dock = dockRef.current;
      const line = lineRef.current;
      const anchor = anchorRef.current;
      const socket = socketRef.current;

      const cur = btnPosRef.current;
      const tgt = targetPosRef.current;

      cur.x += (tgt.x - cur.x) * 0.16;
      cur.y += (tgt.y - cur.y) * 0.16;

      if (Math.abs(cur.x) < 0.05 && Math.abs(tgt.x) < 0.05) cur.x = 0;
      if (Math.abs(cur.y) < 0.05 && Math.abs(tgt.y) < 0.05) cur.y = 0;

      if (btn) {
        btn.style.transform = `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px, 0)`;
      }

      const displacement = Math.hypot(cur.x, cur.y);
      const showTether = !isReadyRef.current && displacement > 3;

      if (dock && line && anchor) {
        if (showTether) {
          const cx = dock.clientWidth / 2;
          const cy = dock.clientHeight / 2;
          const x2 = cx + cur.x;
          const y2 = cy + cur.y;

          line.setAttribute('x1', String(cx));
          line.setAttribute('y1', String(cy));
          line.setAttribute('x2', String(x2));
          line.setAttribute('y2', String(y2));
          line.style.opacity = '1';

          anchor.setAttribute('cx', String(x2));
          anchor.setAttribute('cy', String(y2));
          anchor.style.opacity = '1';
        } else {
          line.style.opacity = '0';
          anchor.style.opacity = '0';
        }
      }

      if (socket) {
        socket.style.opacity = showTether ? '1' : '0';
        socket.style.transform = showTether
          ? 'translate(-50%, -50%) scale(1)'
          : 'translate(-50%, -50%) scale(0.4)';
      }

      rafId = window.requestAnimationFrame(updateVisuals);
    };

    const handleMouseMove = (e: MouseEvent) => {
      dodgeFromPoint(e.clientX, e.clientY, false);
    };

    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    rafId = window.requestAnimationFrame(updateVisuals);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      window.cancelAnimationFrame(rafId);
    };
  }, [dodgeFromPoint]);

  const handleTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    if (isReady || loading) return;
    const touch = e.touches[0];
    if (!touch) return;
    lastTouchDodgeAtRef.current = Date.now();
    dodgeFromPoint(touch.clientX, touch.clientY, true);
    onIncompleteAttempt?.();
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      e.preventDefault();
      return;
    }
    if (!isReady) {
      e.preventDefault();
      // Avoid double-dodging immediately after touchstart
      if (Date.now() - lastTouchDodgeAtRef.current > 250) {
        dodgeFromPoint(e.clientX, e.clientY, true);
        onIncompleteAttempt?.();
      }
      return;
    }
    onClick?.();
  };

  return (
    <div ref={dockRef} className="relative w-full h-12 my-1 select-none touch-manipulation">
      {/* Center Socket Anchor */}
      <span
        ref={socketRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-3.5 w-3.5 rounded-full bg-emerald-500/25 border-2 border-emerald-500 dark:border-emerald-400 transition-all duration-200 z-[1]"
        style={{ opacity: 0, transform: 'translate(-50%, -50%) scale(0.4)' }}
      />

      {/* Elastic Dashed SVG Tether */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-[1]"
      >
        <line
          ref={lineRef}
          stroke="#10b981"
          strokeWidth="2.5"
          strokeDasharray="5 5"
          strokeLinecap="round"
          style={{ opacity: 0, transition: 'opacity 160ms ease' }}
        />
        <circle
          ref={anchorRef}
          r="4.5"
          fill="#10b981"
          style={{ opacity: 0, transition: 'opacity 160ms ease' }}
        />
      </svg>

      {/* Tethered Interactive Action Button */}
      <button
        ref={buttonRef}
        type={type}
        onTouchStart={handleTouchStart}
        onClick={handleClick}
        aria-disabled={!isReady || loading}
        className={`relative z-[2] w-full h-12 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#14141c] cursor-pointer will-change-transform ${
          isReady
            ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white shadow-lg shadow-emerald-600/25 active:scale-[0.98]'
            : 'bg-slate-900 text-white dark:bg-white dark:text-[#0d0d12] shadow-md shadow-slate-900/15 dark:shadow-black/40 border border-slate-800/40 dark:border-white/20'
        } ${loading ? 'opacity-85 cursor-wait' : ''}`}
      >
        {loading ? (
          <>
            <span
              aria-hidden="true"
              className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin"
            />
            <span>{loadingLabel}</span>
          </>
        ) : (
          <>
            {showLockIcon && <Lock className={`h-4 w-4 ${isReady ? 'opacity-100' : 'opacity-70'}`} />}
            <span>{label}</span>
          </>
        )}
      </button>
    </div>
  );
}
