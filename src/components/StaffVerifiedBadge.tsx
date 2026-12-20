import { StaffRole } from '../types/database';

interface StaffVerifiedBadgeProps {
  role?: StaffRole | string | null;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-[18px] w-[18px]',
};

/**
 * Verification badge for system operators:
 * - Admin ONLY: Facebook-style blue verified seal (#1877F2)
 * - Every other staff operator: matching black verified seal (#111827)
 */
export function StaffVerifiedBadge({
  role,
  size = 'sm',
  className = '',
}: StaffVerifiedBadgeProps) {
  const isAdmin = role === 'admin';
  const title = isAdmin ? 'Verified Admin' : 'Verified Staff';

  return (
    <span
      title={title}
      aria-label={title}
      role="img"
      className={`inline-flex items-center justify-center shrink-0 align-middle ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${SIZE_CLASSES[size]} ${
          isAdmin ? '' : 'dark:drop-shadow-[0_0_0.75px_rgba(255,255,255,0.85)]'
        }`}
      >
        <path
          d="M12 2.25l2.18 1.54 2.66-.13 1.07 2.44 2.38 1.2-.22 2.65 1.43 2.26-1.43 2.26.22 2.65-2.38 1.2-1.07 2.44-2.66-.13L12 21.75l-2.18-1.54-2.66.13-1.07-2.44-2.38-1.2.22-2.65L2.5 12l1.43-2.26-.22-2.65 2.38-1.2 1.07-2.44 2.66.13L12 2.25z"
          fill={isAdmin ? '#1877F2' : '#111827'}
        />
        <path
          d="M9.1 12.2l1.95 1.95 4.05-4.3"
          stroke="#FFFFFF"
          strokeWidth="2.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
