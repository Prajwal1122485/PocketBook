export const CURRENCIES = [
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', locale: 'en-IN' },
  { code: 'USD', symbol: '$', name: 'US Dollar', locale: 'en-US' },
  { code: 'EUR', symbol: '€', name: 'Euro', locale: 'de-DE' },
  { code: 'GBP', symbol: '£', name: 'British Pound', locale: 'en-GB' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', locale: 'en-AU' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', locale: 'en-CA' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', locale: 'en-SG' },
  { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham', locale: 'en-AE' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen', locale: 'ja-JP' },
  { code: 'BDT', symbol: '৳', name: 'Bangladeshi Taka', locale: 'en-BD' },
  { code: 'PKR', symbol: 'Rs', name: 'Pakistani Rupee', locale: 'en-PK' },
  { code: 'NPR', symbol: 'रू', name: 'Nepalese Rupee', locale: 'en-NP' },
  { code: 'LKR', symbol: 'Rs', name: 'Sri Lankan Rupee', locale: 'en-LK' },
  { code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit', locale: 'en-MY' },
] as const;

export const COMMON_BANKS = [
  'State Bank of India (SBI)',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Canara Bank',
  'Bank of Baroda',
  'Punjab National Bank (PNB)',
  'Union Bank of India',
  'Indian Bank',
  'Federal Bank',
  'IDFC First Bank',
  'Yes Bank',
  'Paytm Payments Bank',
  'Chase',
  'Bank of America',
  'Monzo',
  'Revolut',
  'HSBC',
  'Other / Local Bank',
];

export const STUDENT_QUICK_PRESETS = [
  { title: 'Chai / Tea', amount: 15, category: 'Snacks & Tea' },
  { title: 'Canteen Lunch', amount: 60, category: 'Food' },
  { title: 'Auto / Bus Fare', amount: 30, category: 'Transport' },
  { title: 'Print / Xerox', amount: 10, category: 'Others' },
  { title: 'Coffee', amount: 40, category: 'Snacks & Tea' },
  { title: 'Evening Snack', amount: 25, category: 'Snacks & Tea' },
];

export const CATEGORY_COLOR_SWATCHES = [
  '#1B5E48',
  '#2C4C6B',
  '#A64B32',
  '#B45309',
  '#0F766E',
  '#375A7F',
  '#9F1239',
  '#475569',
  '#6B7280',
];

export function getCurrencyMeta(code: string) {
  return CURRENCIES.find((c) => c.code === code) || CURRENCIES[0];
}

export function formatMoney(cents: number, currency = 'INR', options?: { showSign?: boolean; compact?: boolean }): string {
  const meta = getCurrencyMeta(currency);
  const absVal = Math.abs(cents) / 100;
  const isWhole = Math.abs(cents) % 100 === 0;
  try {
    const formatted = new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      minimumFractionDigits: options?.compact && isWhole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(absVal);

    if (cents < 0) return `-${formatted}`;
    if (options?.showSign && cents > 0) return `+${formatted}`;
    return formatted;
  } catch {
    const fallback = `${meta.symbol}${absVal.toFixed(2)}`;
    if (cents < 0) return `-${fallback}`;
    if (options?.showSign && cents > 0) return `+${fallback}`;
    return fallback;
  }
}

export function parseAmountToCents(input: string | number): number {
  const cleaned = String(input).replace(/[^\d.]/g, '');
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function centsToInput(cents: number): string {
  if (!cents) return '';
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function yesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function currentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: y !== new Date().getFullYear() ? 'numeric' : undefined });
}

export function formatFullDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

export function checkPasswordStrength(password: string): { score: number; label: string; color: string; hints: string[] } {
  const hints: string[] = [];
  let score = 0;
  if (password.length >= 8) score += 1;
  else hints.push('8+ characters');
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  else hints.push('Upper & lowercase');
  if (/\d/.test(password)) score += 1;
  else hints.push('A number');
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else hints.push('A symbol (!@#$)');

  const meta = [
    { label: 'Too weak', color: '#b42318' },
    { label: 'Weak', color: '#b42318' },
    { label: 'Fair', color: '#a16207' },
    { label: 'Good', color: '#1b5e48' },
    { label: 'Strong', color: '#166534' },
    { label: 'Very strong', color: '#166534' },
  ][Math.min(score, 5)];

  return { score, label: meta.label, color: meta.color, hints };
}

export function parseUserAgentLabel(ua: string): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Device';
  return `${browser} on ${os}`;
}

export function accountTypeLabel(type: string): string {
  switch (type) {
    case 'bank':
      return 'Bank Account';
    case 'cash':
      return 'Cash';
    case 'upi':
      return 'UPI Linked';
    case 'wallet':
      return 'Digital Wallet';
    default:
      return type;
  }
}
