import type { ReactNode } from 'react';
import { audio } from '@/game/audio/synth';

// Hextech-style button: navy fill, thin gold border, gold text on hover.

interface HexButtonProps {
  children: ReactNode;
  onClick: () => void;
  variant?: 'primary' | 'ghost';
  disabled?: boolean;
  className?: string;
}

export function HexButton({
  children,
  onClick,
  variant = 'ghost',
  disabled = false,
  className = '',
}: HexButtonProps) {
  const base =
    'pointer-events-auto cursor-pointer border px-5 py-2.5 font-display text-sm font-bold tracking-[0.18em] uppercase transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-40';
  const styles =
    variant === 'primary'
      ? 'border-hex-gold bg-gradient-to-b from-[#1e3a5f] to-[#0d1b33] text-hex-goldbright shadow-[0_0_18px_rgba(200,170,110,0.25)] hover:shadow-[0_0_26px_rgba(200,170,110,0.45)] hover:text-white'
      : 'border-hex-gold/50 bg-hex-panel/80 text-hex-gold hover:border-hex-gold hover:bg-[#16294d] hover:text-hex-goldbright';
  return (
    <button
      type="button"
      disabled={disabled}
      className={`${base} ${styles} ${className}`}
      onClick={() => {
        audio.unlock();
        audio.click();
        onClick();
      }}
    >
      {children}
    </button>
  );
}
