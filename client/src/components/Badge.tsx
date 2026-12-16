import React from 'react';

interface BadgeProps {
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand';
  children: React.ReactNode;
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', children, size = 'sm' }) => {
  const sizeStyles = size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';

  const variantStyles = {
    success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    warning: 'bg-amber-50 text-amber-700 border border-amber-200',
    danger: 'bg-rose-50 text-rose-700 border border-rose-200',
    info: 'bg-cyan-50 text-cyan-800 border border-cyan-200',
    brand: 'bg-[#6657F5]/10 text-[#6657F5] border border-[#6657F5]/20',
    neutral: 'bg-slate-100 text-[#64748B] border border-slate-200',
  }[variant];

  return (
    <span className={`inline-flex items-center font-semibold rounded-full ${sizeStyles} ${variantStyles}`}>
      {children}
    </span>
  );
};
