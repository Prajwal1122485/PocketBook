export type MascotMood = 'great' | 'steady' | 'caution' | 'alert';

const MOOD_COPY: Record<MascotMood, { badge: string; tone: string }> = {
  great: { badge: 'Saving Strong', tone: '#166534' },
  steady: { badge: 'On Track', tone: '#1b5e48' },
  caution: { badge: 'Watch Spend', tone: '#a16207' },
  alert: { badge: 'Over Budget', tone: '#b42318' },
};

/**
 * Friendly mini mascot inspired by the login character that reacts
 * dynamically to your monthly savings rate and budget health.
 */
export function PocketMascot({ mood = 'steady' }: { mood?: MascotMood }) {
  const accent = MOOD_COPY[mood].tone;
  return (
    <div className="relative w-[84px] h-[88px] shrink-0 select-none" aria-hidden="true">
      {/* Floating ambient coin sparkles when doing great */}
      {mood === 'great' && (
        <>
          <span
            className="coin-drift absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#FFD600] border border-[#18181b]/40 text-[9px] font-bold text-[#18181b] flex items-center justify-center shadow-sm"
          >
            ₹
          </span>
          <span
            className="coin-drift absolute top-4 -left-2 w-3 h-3 rounded-full bg-[#38BDF8]"
            style={{ animationDelay: '1s' }}
          />
        </>
      )}

      <svg viewBox="0 0 92 96" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full drop-shadow-sm">
        <ellipse cx="46" cy="90" rx="22" ry="4" fill="rgba(0,0,0,0.12)" />

        <g className="mascot-bob">
          {/* Shirt / shoulders */}
          <path
            d="M27 64 Q46 56 65 64 L68 88 H24 Z"
            fill="#FFFFFF"
            stroke="#18181B"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M27 78 H65" stroke={accent} strokeWidth="4" opacity="0.25" />

          {/* Waving hand or coffee cup */}
          {mood === 'great' ? (
            <g className="mascot-wave">
              <path d="M63 66 Q76 58 76 44" stroke="#F8C8A0" strokeWidth="7" strokeLinecap="round" />
              <circle cx="76" cy="42" r="4.5" fill="#F8C8A0" stroke="#18181B" strokeWidth="2" />
            </g>
          ) : (
            <g>
              <path d="M63 68 L72 74" stroke="#F8C8A0" strokeWidth="6.5" strokeLinecap="round" />
              <rect x="68" y="64" width="12" height="12" rx="3" fill="#FFD600" stroke="#18181B" strokeWidth="2" />
              <path d="M71 61 Q72 57 71 54" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M76 61 Q77 57 76 54" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
            </g>
          )}

          {/* Neck */}
          <rect x="40" y="50" width="12" height="10" rx="4" fill="#F8C8A0" stroke="#18181B" strokeWidth="2" />

          {/* Head */}
          <circle cx="46" cy="36" r="20" fill="#F8C8A0" stroke="#18181B" strokeWidth="2.5" />

          {/* Spiky hair */}
          <path
            d="M26 33 Q24 14 44 12 Q51 4 58 13 Q70 11 66 25 Q70 28 65 33 Q55 21 44 23 Q34 24 26 33 Z"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Eyes (animated blink) */}
          <g className="mascot-blink">
            <circle cx="40" cy="36" r="2.4" fill="#18181B" />
            <circle cx="53" cy="36" r="2.4" fill="#18181B" />
          </g>

          {/* Cheeks */}
          <ellipse cx="34" cy="42" rx="3.2" ry="1.8" fill="#F87171" opacity="0.45" />
          <ellipse cx="59" cy="42" rx="3.2" ry="1.8" fill="#F87171" opacity="0.45" />

          {/* Expression */}
          {mood === 'great' ? (
            <path d="M40 43 Q46.5 51 53 43 Z" fill="#18181B" />
          ) : mood === 'alert' ? (
            <path d="M41 47 Q46.5 42 52 47" stroke="#18181B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          ) : mood === 'caution' ? (
            <path d="M41 45 H52" stroke="#18181B" strokeWidth="2.2" strokeLinecap="round" />
          ) : (
            <path d="M41 43 Q46.5 48 52 43" stroke="#18181B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          )}
        </g>
      </svg>
    </div>
  );
}
