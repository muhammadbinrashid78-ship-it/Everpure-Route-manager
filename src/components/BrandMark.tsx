import React from 'react';

interface BrandMarkProps {
  className?: string;
  inverted?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'h-8 w-8', inverted = false }) => {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <rect
        width="64"
        height="64"
        rx="14"
        fill={inverted ? '#FFFFFF' : '#0E3B2E'}
      />
      <path
        d="M32 12C32 12 18 27.5 18 38C18 45.732 24.268 52 32 52C39.732 52 46 45.732 46 38C46 27.5 32 12 32 12Z"
        fill={inverted ? '#0E3B2E' : '#FFFFFF'}
      />
      <path
        d="M32 23C32 23 24.5 31.8 24.5 37.4C24.5 41.542 27.858 44.9 32 44.9C36.142 44.9 39.5 41.542 39.5 37.4C39.5 31.8 32 23 32 23Z"
        fill={inverted ? '#FFFFFF' : '#115E43'}
      />
      <path
        d="M27.2 38L30.6 41.4L37.2 34.4"
        stroke={inverted ? '#0E3B2E' : '#FFFFFF'}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
