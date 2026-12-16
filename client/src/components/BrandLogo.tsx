import React from 'react';

export interface BrandMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light';
  className?: string;
}

/**
 * Geometric O/C symbol communicating connection, intelligence, and digital infrastructure.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  variant = 'dark',
  className = '',
}) => {
  const dimensions = {
    xs: 'w-7 h-7',
    sm: 'w-8 h-8',
    md: 'w-9 h-9',
    lg: 'w-11 h-11',
  }[size];

  const isDarkContainer = variant === 'dark';

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${dimensions} shrink-0 ${className}`}
      aria-hidden="true"
    >
      <rect
        width="40"
        height="40"
        rx="11"
        fill={isDarkContainer ? '#111A2D' : '#080D1B'}
      />
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.25"
        stroke={isDarkContainer ? '#A5B4FC' : '#6657F5'}
        strokeOpacity={isDarkContainer ? '0.28' : '0.35'}
        strokeWidth="1.5"
      />
      {/* Outer geometric C-portal arc */}
      <path
        d="M27.8 14.2C25.8 11.4 22.6 9.8 19 9.8C13.0353 9.8 8.2 14.6353 8.2 20.6C8.2 26.5647 13.0353 31.4 19 31.4C22.6 31.4 25.8 29.8 27.8 27"
        stroke="#6657F5"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      {/* Inner geometric O-ring */}
      <circle cx="19" cy="20.6" r="4.8" stroke="#FFFFFF" strokeWidth="2.6" />
      {/* Precision data connection bridge & cyan node */}
      <path d="M23.8 20.6H30.2" stroke="#22D3EE" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="30.6" cy="20.6" r="2.1" fill="#22D3EE" />
    </svg>
  );
};

export interface BrandLogoProps {
  /** Surface the logo sits on: 'dark' (Midnight/Deep Navy) or 'light' (White/Cloud) */
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'dark',
  size = 'md',
  subtitle,
  className = '',
}) => {
  const textSizes = {
    sm: 'text-lg',
    md: 'text-xl',
    lg: 'text-2xl',
  }[size];

  const markSize = size === 'lg' ? 'lg' : size === 'sm' ? 'sm' : 'md';
  const isDarkSurface = variant === 'dark';

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <BrandMark size={markSize} variant={variant} />
      <div className="flex flex-col leading-none">
        <span
          className={`font-display font-extrabold tracking-tight ${textSizes} ${
            isDarkSurface ? 'text-white' : 'text-[#080D1B]'
          }`}
        >
          ONCE
          <span className={isDarkSurface ? 'text-[#A5B4FC]' : 'text-[#6657F5]'}>
            Clic
          </span>
        </span>
        {subtitle && (
          <span
            className={`text-[10px] font-semibold uppercase tracking-[0.14em] mt-0.5 ${
              isDarkSurface ? 'text-[#22D3EE]/90' : 'text-[#64748B]'
            }`}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
};
