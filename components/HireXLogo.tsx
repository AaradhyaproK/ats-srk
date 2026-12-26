import React from 'react';
import { Link } from 'react-router-dom';

interface HireXLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'full' | 'icon' | 'badge';
  withLink?: boolean;
  to?: string;
  isDark?: boolean;
}

export const HireXMark: React.FC<{ size?: number; className?: string; isDark?: boolean }> = ({
  size = 36,
  className = '',
  isDark = false,
}) => {
  return (
    <img
      src="/srk-logo.png"
      alt="SRK Multiservices"
      width={size}
      height={size}
      decoding="async"
      style={{ height: size, width: 'auto' }}
      className={`shrink-0 object-contain transition-transform duration-200 hover:scale-105 select-none ${isDark ? 'brightness-110' : ''} ${className}`}
    />
  );
};

export const HireXLogo: React.FC<HireXLogoProps> = ({
  className = '',
  size = 'md',
  variant = 'full',
  withLink = false,
  to = '/',
  isDark,
}) => {
  const sizeMap = {
    sm: { icon: 24, sub: 'text-[8px]' },
    md: { icon: 30, sub: 'text-[9px]' },
    lg: { icon: 38, sub: 'text-[10px]' },
    xl: { icon: 46, sub: 'text-[11px]' },
  };

  const currentSize = sizeMap[size];

  const content = (
    <div className={`inline-flex flex-col items-start justify-center leading-none select-none ${className}`}>
      {/* SRK Multiservices Logo */}
      <HireXMark size={currentSize.icon} isDark={isDark} />

      {/* Minimal subtle "Powered by SNAB" below logo */}
      {variant === 'full' && (
        <span className={`mt-1 tracking-[0.08em] uppercase font-medium text-[#73766C] dark:text-neutral-400 whitespace-nowrap ${currentSize.sub}`}>
          Powered by <span className="font-semibold text-[#111215]/75 dark:text-white/80">SNAB</span>
        </span>
      )}
    </div>
  );

  if (withLink) {
    return (
      <Link to={to} className="group inline-flex items-center">
        {content}
      </Link>
    );
  }

  return content;
};

export default HireXLogo;
