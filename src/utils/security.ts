/**
 * Shared client-side output safety helpers.
 */

const CSV_FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Neutralizes spreadsheet formula injection before quoting a CSV cell.
 */
export function toSafeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix =
    raw.length > 0 && CSV_FORMULA_PREFIXES.some((prefix) => raw.startsWith(prefix));
  const neutralized = needsPrefix ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * Builds and triggers download of a UTF-8 CSV file with safe cell escaping.
 */
export function downloadSafeCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
): void {
  const safeFile = `${sanitizeFilename(filename.replace(/\.csv$/i, ''))}.csv`;
  const lines = [
    headers.map(toSafeCsvCell).join(','),
    ...rows.map((row) => row.map(toSafeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFile;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Restricts download filenames to safe alphanumeric, dash, and underscore characters.
 */
export function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'export';
}

/**
 * Evaluates password strength for Admin/Staff accounts.
 */
export function checkPasswordStrength(password: string): {
  valid: boolean;
  score: number;
  hasLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
} {
  const hasLength = password.length >= 10;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const score = [hasLength, hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;
  return {
    valid: hasLength && score >= 4,
    score,
    hasLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSymbol,
  };
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(webm|mp4|ogg|mpeg|wav|aac)(;[a-zA-Z0-9=\-\s]+)?;base64,[A-Za-z0-9+/=]+$/;

/**
 * Allows only strictly validated base64 raster image data URLs for avatars.
 */
export function isSafeImageDataUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.length <= 200000 && SAFE_IMAGE_DATA_URL_RE.test(value);
}

/**
 * Returns the avatar URL only if it passes strict raster base64 validation.
 */
export function getSafeAvatarUrl(value: string | null | undefined): string {
  return value && isSafeImageDataUrl(value) ? value : '';
}

/**
 * Allows only strictly validated base64 audio data URLs for voice notes.
 */
export function isSafeAudioDataUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.length > 20 && value.length <= 450000 && SAFE_AUDIO_DATA_URL_RE.test(value);
}
