import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { checkPasswordStrength, COMMON_BANKS, CURRENCIES, parseAmountToCents } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { User } from '../types';
import { Button, Input, Select } from './ui';

/**
 * Articulated cartoon character carrying a bucket, closely matching the
 * bucket-splash reveal animation in the user's reference video.
 */
function BucketCharacterSvg() {
  return (
    <svg
      width="126"
      height="156"
      viewBox="0 0 126 156"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="drop-shadow-lg select-none"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="56" cy="147" rx="28" ry="6" fill="rgba(0,0,0,0.16)" />

      {/* Back leg */}
      <g className="guy-leg-r">
        <path d="M51 98 L46 130" stroke="#2D3748" strokeWidth="9" strokeLinecap="round" />
        <path d="M40 132 L54 132 Q58 132 58 136 L40 136 Z" fill="#1F2937" />
        <path d="M40 135 L58 135" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
      </g>

      {/* Front leg */}
      <g className="guy-leg-l">
        <path d="M62 98 L68 130" stroke="#1E293B" strokeWidth="9" strokeLinecap="round" />
        <path d="M61 132 L76 132 Q80 132 80 136 L61 136 Z" fill="#111827" />
        <path d="M61 135 L80 135" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
      </g>

      {/* Bobbing upper body */}
      <g className="guy-bob">
        {/* Shorts */}
        <path d="M42 84 H70 L73 102 H59 L56 93 L53 102 H39 Z" fill="#334155" stroke="#111827" strokeWidth="2.5" strokeLinejoin="round" />

        {/* T-shirt torso */}
        <path
          d="M41 56 Q56 50 71 56 L72 86 H40 Z"
          fill="#FFFFFF"
          stroke="#111827"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Subtle pocket tee stripe */}
        <path d="M42 74 H70" stroke="#38BDF8" strokeWidth="3" opacity="0.55" />

        {/* Back arm */}
        <path d="M44 62 Q33 70 36 80" stroke="#F8C8A0" strokeWidth="7" strokeLinecap="round" />
        <circle cx="36" cy="80" r="4" fill="#F8C8A0" stroke="#111827" strokeWidth="2" />

        {/* Neck */}
        <rect x="51" y="45" width="10" height="10" rx="3" fill="#F8C8A0" stroke="#111827" strokeWidth="2" />

        {/* Head */}
        <circle cx="57" cy="33" r="17" fill="#F8C8A0" stroke="#111827" strokeWidth="2.5" />
        {/* Hair (spiky cartoon look) */}
        <path
          d="M40 31 Q38 14 55 13 Q60 6 66 13 Q76 11 73 22 Q77 25 71 29 Q64 21 54 22 Q45 23 40 31 Z"
          fill="#3F3F46"
          stroke="#111827"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Ear */}
        <circle cx="41" cy="34" r="4" fill="#F8C8A0" stroke="#111827" strokeWidth="2" />
        {/* Cheerful eyes & smile */}
        <circle cx="62" cy="32" r="2.2" fill="#111827" />
        <circle cx="70" cy="32" r="2.2" fill="#111827" />
        <path d="M63 39 Q67 43 71 38" stroke="#111827" strokeWidth="2" strokeLinecap="round" fill="none" />
        <ellipse cx="59" cy="37" rx="3" ry="1.6" fill="#F87171" opacity="0.45" />

        {/* Throwing Arm + Bucket */}
        <g className="guy-arm-bucket">
          <path d="M67 61 L83 68" stroke="#F8C8A0" strokeWidth="8" strokeLinecap="round" />
          {/* Hand */}
          <circle cx="85" cy="69" r="4.5" fill="#F8C8A0" stroke="#111827" strokeWidth="2" />
          {/* Bucket handle */}
          <path d="M82 65 Q98 54 114 68" stroke="#475569" strokeWidth="2.5" fill="none" />
          {/* Bucket body */}
          <path
            d="M84 68 L114 68 L109 98 Q99 102 89 98 Z"
            fill="#64748B"
            stroke="#111827"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Water rim inside bucket */}
          <ellipse cx="99" cy="69" rx="15" ry="4" fill="#38BDF8" stroke="#111827" strokeWidth="2" />
          {/* Shine on bucket */}
          <path d="M90 74 L92 92" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
        </g>
      </g>
    </svg>
  );
}

/**
 * Water/paint splash burst radiating out right as the card pops into view.
 */
function WaterSplashSvg() {
  return (
    <svg
      viewBox="0 0 460 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-[460px] max-w-[95vw] h-auto pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Dynamic blue splash rays */}
      <path d="M230 180 L110 70 Q135 55 155 82 Z" fill="#38BDF8" />
      <path d="M230 180 L355 58 Q372 78 345 102 Z" fill="#0EA5E9" />
      <path d="M230 180 L405 165 Q415 190 385 202 Z" fill="#38BDF8" />
      <path d="M230 180 L345 292 Q325 310 302 282 Z" fill="#0284C7" />
      <path d="M230 180 L105 280 Q86 258 118 238 Z" fill="#38BDF8" />
      <path d="M230 180 L55 155 Q52 128 88 135 Z" fill="#7DD3FC" />
      <path d="M230 180 L232 32 Q258 28 256 64 Z" fill="#7DD3FC" />
      <path d="M230 180 L225 326 Q198 330 202 294 Z" fill="#0EA5E9" />

      {/* Droplets */}
      <circle cx="92" cy="48" r="10" fill="#38BDF8" />
      <circle cx="384" cy="44" r="12" fill="#0EA5E9" />
      <circle cx="430" cy="148" r="8" fill="#FFFFFF" opacity="0.85" />
      <circle cx="412" cy="238" r="11" fill="#38BDF8" />
      <circle cx="366" cy="316" r="9" fill="#FFFFFF" opacity="0.85" />
      <circle cx="80" cy="300" r="12" fill="#0EA5E9" />
      <circle cx="36" cy="196" r="9" fill="#FFFFFF" opacity="0.85" />
      <circle cx="52" cy="106" r="7" fill="#38BDF8" />
      <circle cx="190" cy="26" r="8" fill="#FFFFFF" opacity="0.9" />
      <circle cx="298" cy="36" r="7" fill="#38BDF8" />
      <circle cx="152" cy="328" r="9" fill="#7DD3FC" />
      <circle cx="272" cy="332" r="7" fill="#FFFFFF" opacity="0.85" />
    </svg>
  );
}

export function AuthScreen() {
  const { setUser, refreshReferenceData, toast } = useApp();
  const [animKey, setAnimKey] = useState(0);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHint, setShowForgotHint] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Signup Step 1
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [collegeName, setCollegeName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Signup Step 2 (mandatory default bank + cash + currency + cycle)
  const [bankChoice, setBankChoice] = useState(COMMON_BANKS[0]);
  const [customBankName, setCustomBankName] = useState('');
  const [bankLabel, setBankLabel] = useState('Primary Savings');
  const [bankLast4, setBankLast4] = useState('');
  const [bankOpening, setBankOpening] = useState('0');
  const [cashOpening, setCashOpening] = useState('0');
  const [currency, setCurrency] = useState('INR');
  const [monthlyStartDay, setMonthlyStartDay] = useState(1);

  const strength = checkPasswordStrength(password);

  function triggerShake(msg: string) {
    setError(msg);
    setShake(false);
    requestAnimationFrame(() => setShake(true));
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api<{ user: User }>('/api/auth/login', {
        method: 'POST',
        body: { email: loginEmail.trim(), password: loginPassword, rememberMe },
      });
      setUser(res.user);
      await refreshReferenceData();
      toast(`Welcome back, ${res.user.name.split(' ')[0]}!`);
    } catch (err) {
      triggerShake(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  function handleNextStep(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) return triggerShake('Please enter your full name.');
    if (!email.includes('@')) return triggerShake('Please enter a valid email address.');
    if (password.length < 8 || strength.score < 2) {
      return triggerShake('Choose a stronger password (at least 8 characters with letters and numbers/symbols).');
    }
    if (password !== confirmPassword) return triggerShake('Passwords do not match.');
    setStep(2);
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const finalBank = bankChoice === 'Other / Local Bank' ? customBankName.trim() : bankChoice;
    if (finalBank.length < 2) return triggerShake('Please select or enter your default bank name.');
    setBusy(true);
    try {
      const res = await api<{ user: User }>('/api/auth/signup', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim(),
          password,
          collegeName: collegeName.trim(),
          currency,
          monthlyStartDay,
          bankName: finalBank,
          bankLabel: bankLabel.trim() || `${finalBank} Account`,
          bankLast4: bankLast4.replace(/\D/g, '').slice(-4),
          bankOpeningBalanceCents: parseAmountToCents(bankOpening),
          cashOpeningBalanceCents: parseAmountToCents(cashOpening),
        },
      });
      setUser(res.user);
      await refreshReferenceData();
      toast('Account created! You will stay signed in automatically.');
    } catch (err) {
      triggerShake(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      key={animKey}
      className="min-h-screen w-full relative overflow-hidden flex flex-col items-center justify-center px-4 py-10"
      style={{
        background: 'radial-gradient(circle at 50% 42%, #FFEC47 0%, #FFD600 58%, #FFC300 100%)',
      }}
    >
      {/* Subtle floating decorative dots/coins in background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="coin-drift absolute top-[12%] left-[10%] w-10 h-10 rounded-full border-2 border-[#18181b]/15 bg-white/25" style={{ animationDelay: '0s' }} />
        <div className="coin-drift absolute top-[18%] right-[14%] w-6 h-6 rounded-full bg-white/35" style={{ animationDelay: '1.4s' }} />
        <div className="coin-drift absolute bottom-[18%] left-[16%] w-8 h-8 rounded-lg rotate-12 border-2 border-[#18181b]/10 bg-white/20" style={{ animationDelay: '0.7s' }} />
        <div className="coin-drift absolute bottom-[14%] right-[10%] w-14 h-14 rounded-full border-2 border-white/40 bg-[#FFE866]/30" style={{ animationDelay: '2.1s' }} />
        <div className="coin-drift absolute top-[55%] left-[6%] w-4 h-4 rounded-full bg-[#38BDF8]/35" style={{ animationDelay: '2.6s' }} />
        <div className="coin-drift absolute top-[45%] right-[7%] w-5 h-5 rounded-full bg-[#38BDF8]/30" style={{ animationDelay: '1.9s' }} />
      </div>

      {/* Top brand pill */}
      <div className="absolute top-5 left-5 sm:top-7 sm:left-8 flex items-center gap-2.5 z-30">
        <div className="w-8 h-8 rounded-xl bg-[#18181b] text-[#FFD600] flex items-center justify-center font-display font-semibold text-lg shadow-md">
          P
        </div>
        <span className="font-display text-lg font-semibold text-[#18181b] tracking-tight">Pocketbook</span>
      </div>

      {/* Replay button (top-right) */}
      <button
        type="button"
        onClick={() => setAnimKey((k) => k + 1)}
        title="Replay splash animation"
        className="absolute top-5 right-5 sm:top-7 sm:right-8 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 hover:bg-white text-[#18181b] text-xs font-semibold shadow-sm backdrop-blur-sm transition-all cursor-pointer btn-animated"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Replay</span>
      </button>

      {/* Expanding splash ring */}
      <div className="splash-ring-layer pointer-events-none absolute inset-0 flex items-center justify-center z-10">
        <div className="w-[420px] h-[420px] rounded-full border-[6px] border-[#38BDF8]" />
      </div>

      {/* Cartoon water splash burst */}
      <div className="splash-burst-layer pointer-events-none absolute inset-0 flex items-center justify-center z-10">
        <WaterSplashSvg />
      </div>

      {/* Main animated Login / Sign Up Card (pops out of the splash!) */}
      <div className={`relative z-20 w-full ${mode === 'signup' ? 'max-w-[440px]' : 'max-w-[390px]'} splash-card-reveal`}>
        <div
          className={`bg-white/95 backdrop-blur-md border border-white rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.16)] ${
            shake ? 'form-shake' : ''
          }`}
          style={{
            // Ensure readable dark text regardless of selected app theme
            ['--ink' as string]: '#18181b',
            ['--ink-secondary' as string]: '#4a4843',
            ['--ink-muted' as string]: '#76736c',
            ['--surface' as string]: '#ffffff',
            ['--surface-muted' as string]: '#f5f4f0',
            ['--border' as string]: '#e6e2d6',
            ['--border-strong' as string]: '#d4cfbf',
            ['--accent' as string]: '#d4a100',
            ['--accent-soft' as string]: 'rgba(255, 214, 0, 0.25)',
          }}
        >
          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="text-center mb-5">
                <h1 className="text-2xl font-bold text-[#18181b] tracking-tight">Welcome back</h1>
                <p className="text-xs text-[#6b6860] mt-1">Log in to continue to your Pocketbook</p>
              </div>

              {error && (
                <div className="px-3 py-2 rounded-xl bg-[#fceeed] border border-[#b42318]/20 text-xs text-[#b42318] font-medium text-center">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#3f3d38] mb-1.5">Email</label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@college.edu"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#e5e2d9] bg-[#f7f7f5] px-3.5 py-2.5 text-sm text-[#18181b] placeholder:text-[#9c9990] transition-all focus:outline-none focus:bg-white focus:border-[#FFD600] focus:ring-4 focus:ring-[#FFD600]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3f3d38] mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#e5e2d9] bg-[#f7f7f5] pl-3.5 pr-10 py-2.5 text-sm text-[#18181b] placeholder:text-[#9c9990] transition-all focus:outline-none focus:bg-white focus:border-[#FFD600] focus:ring-4 focus:ring-[#FFD600]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#807c73] hover:text-[#18181b] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#55524b] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded accent-[#18181b]"
                />
                Keep me logged in automatically on this device
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#FFD600] hover:bg-[#FFC700] text-[#18181b] text-sm font-bold shadow-[0_6px_18px_rgba(255,199,0,0.45)] cursor-pointer btn-animated btn-shimmer disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {busy ? 'Logging in...' : 'Log in'}
                {!busy && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="flex items-center justify-between text-xs pt-2 text-[#6b6860]">
                <button
                  type="button"
                  onClick={() => setShowForgotHint((v) => !v)}
                  className="hover:text-[#18181b] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setStep(1);
                    setError('');
                    setShowForgotHint(false);
                  }}
                  className="font-semibold text-[#18181b] hover:underline cursor-pointer"
                >
                  Sign up
                </button>
              </div>

              {showForgotHint && (
                <div className="animate-in p-3 rounded-xl bg-[#fff8d6] border border-[#ffd600]/60 text-[0.72rem] text-[#5c4a00] leading-relaxed">
                  Pocketbook stores your account locally with scrypt encryption for privacy. You can change your password anytime from <strong>Settings → Security</strong> while signed in.
                </div>
              )}
            </form>
          ) : step === 1 ? (
            <form onSubmit={handleNextStep} className="space-y-3 animate-in">
              <div className="flex items-center justify-between mb-1">
                <div>
                  <h2 className="text-xl font-bold text-[#18181b] tracking-tight">Create account</h2>
                  <p className="text-xs text-[#6b6860]">Step 1 of 2 · Your profile &amp; security</p>
                </div>
                <span className="text-[0.7rem] font-mono-nums font-semibold bg-[#FFF3B0] text-[#18181b] px-2.5 py-1 rounded-full">
                  1 / 2
                </span>
              </div>

              {error && (
                <div className="px-3 py-2 rounded-xl bg-[#fceeed] text-xs text-[#b42318] font-medium">{error}</div>
              )}

              <Input label="Full name" placeholder="e.g. Aarav Sharma" value={name} onChange={(e) => setName(e.target.value)} required />
              <Input label="Email address" type="email" placeholder="aarav@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <Input label="College / University (optional)" placeholder="e.g. NIT Surathkal" value={collegeName} onChange={(e) => setCollegeName(e.target.value)} />

              <div>
                <div className="relative">
                  <Input
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-[2.05rem] text-[#807c73] hover:text-[#18181b] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {password.length > 0 && (
                  <div className="mt-1.5">
                    <div className="flex gap-1 h-1">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-full transition-all duration-300"
                          style={{ backgroundColor: i <= strength.score ? strength.color : '#e6e2d6' }}
                        />
                      ))}
                    </div>
                    <div className="flex justify-between text-[0.68rem] mt-1">
                      <span style={{ color: strength.color }} className="font-medium">{strength.label}</span>
                      {strength.hints.length > 0 && <span className="text-[#76736c]">Add: {strength.hints.slice(0, 2).join(', ')}</span>}
                    </div>
                  </div>
                )}
              </div>
              <Input label="Confirm password" type="password" placeholder="Re-enter password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />

              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-[#FFD600] hover:bg-[#FFC700] text-[#18181b] text-sm font-bold shadow-[0_6px_18px_rgba(255,199,0,0.4)] cursor-pointer btn-animated btn-shimmer flex items-center justify-center gap-2 mt-2"
              >
                Continue to bank setup <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-center text-xs text-[#6b6860] pt-1">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className="font-semibold text-[#18181b] hover:underline cursor-pointer"
                >
                  Log in
                </button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleSignup} className="space-y-3 animate-in">
              <div className="flex items-center justify-between mb-1">
                <div>
                  <h2 className="text-xl font-bold text-[#18181b] tracking-tight">Bank &amp; Cash Setup</h2>
                  <p className="text-xs text-[#6b6860]">Step 2 of 2 · Default account &amp; currency</p>
                </div>
                <span className="text-[0.7rem] font-mono-nums font-semibold bg-[#FFF3B0] text-[#18181b] px-2.5 py-1 rounded-full">
                  2 / 2
                </span>
              </div>

              {error && (
                <div className="px-3 py-2 rounded-xl bg-[#fceeed] text-xs text-[#b42318] font-medium">{error}</div>
              )}

              <Select label="Select default bank account *" value={bankChoice} onChange={(e) => setBankChoice(e.target.value)}>
                {COMMON_BANKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </Select>
              {bankChoice === 'Other / Local Bank' && (
                <Input label="Bank name *" placeholder="Enter your bank name" value={customBankName} onChange={(e) => setCustomBankName(e.target.value)} required />
              )}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <Input label="Account label" value={bankLabel} onChange={(e) => setBankLabel(e.target.value)} />
                </div>
                <Input label="Last 4 digits" placeholder="4821" maxLength={4} value={bankLast4} onChange={(e) => setBankLast4(e.target.value.replace(/\D/g, ''))} />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Input label="Opening bank bal" type="number" step="0.01" min="0" value={bankOpening} onChange={(e) => setBankOpening(e.target.value)} />
                <Input label="Cash in hand" type="number" step="0.01" min="0" value={cashOpening} onChange={(e) => setCashOpening(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Select label="Default currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.symbol} {c.code}</option>
                  ))}
                </Select>
                <Select label="Monthly start day" value={monthlyStartDay} onChange={(e) => setMonthlyStartDay(Number(e.target.value))}>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>Day {d}</option>
                  ))}
                </Select>
              </div>
              <div className="flex gap-2.5 pt-2">
                <Button type="button" variant="secondary" onClick={() => setStep(1)} className="w-24">
                  Back
                </Button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#FFD600] hover:bg-[#FFC700] text-[#18181b] text-sm font-bold shadow-[0_6px_18px_rgba(255,199,0,0.4)] cursor-pointer btn-animated btn-shimmer disabled:opacity-60"
                >
                  {busy ? 'Creating...' : 'Open my ledger'}
                </button>
              </div>
            </form>
          )}
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[0.72rem] font-medium text-[#18181b]/75">
          <ShieldCheck className="w-3.5 h-3.5" /> Stays signed in securely with scrypt + HttpOnly sessions
        </p>
      </div>

      {/* Animated Cartoon Character walking in, splashing bucket, and walking off right */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-30">
        <div className="bucket-guy-track mt-14 sm:mt-16">
          <BucketCharacterSvg />
        </div>
      </div>
    </div>
  );
}
