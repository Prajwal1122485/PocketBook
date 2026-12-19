import { useEffect, useState } from 'react';

const PARTICLES = [
  { x: -120, y: -90, color: '#38BDF8', size: 12, delay: 0 },
  { x: 115, y: -95, color: '#FFD600', size: 14, delay: 0.02 },
  { x: -155, y: -15, color: '#10B981', size: 10, delay: 0.04 },
  { x: 158, y: -10, color: '#38BDF8', size: 11, delay: 0.01 },
  { x: -92, y: -135, color: '#FFD600', size: 9, delay: 0.03 },
  { x: 88, y: -140, color: '#0EA5E9', size: 10, delay: 0.02 },
  { x: -125, y: 72, color: '#34D399', size: 11, delay: 0.05 },
  { x: 128, y: 68, color: '#FFD600', size: 10, delay: 0.03 },
  { x: 0, y: -158, color: '#38BDF8', size: 13, delay: 0 },
  { x: -46, y: -112, color: '#FFFFFF', size: 8, delay: 0.06 },
  { x: 52, y: -108, color: '#FFFFFF', size: 8, delay: 0.04 },
  { x: 0, y: 112, color: '#10B981', size: 9, delay: 0.05 },
];

export function SplashBurst({ burstId }: { burstId: number }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (burstId <= 0) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 900);
    return () => clearTimeout(t);
  }, [burstId]);

  if (!visible) return null;

  return (
    <div
      key={burstId}
      className="fixed inset-0 pointer-events-none z-[70] flex items-center justify-center overflow-hidden"
      aria-hidden="true"
    >
      {/* Expanding ripple ring */}
      <div className="celebration-ring w-48 h-48 rounded-full border-[4px] border-[#38BDF8]" />

      {/* Flying splash droplets */}
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="celebration-drop absolute rounded-full"
          style={{
            width: p.size,
            height: p.size,
            backgroundColor: p.color,
            boxShadow: '0 2px 10px rgba(0,0,0,0.12)',
            ['--dx' as string]: `${p.x}px`,
            ['--dy' as string]: `${p.y}px`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
