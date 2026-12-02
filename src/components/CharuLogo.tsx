/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Official CHARU Stylish Living Brand Logo Component
 */

import React from 'react';

export type LogoThemeVariant = 'on-black' | 'on-red' | 'on-light' | 'white';

interface CharuLogoProps {
  variant?: LogoThemeVariant;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'splash';
  animated?: boolean;
  snakeAnimated?: boolean;
  pureWhiteIcon?: boolean;
  showCompanySubtitle?: boolean;
  className?: string;
}

export const LOGO_ASSET_URL = './assets/charu-logo-white.png';
export const LOGO_LIGHT_ASSET_URL = './assets/charu_cv_logo.png';

export const CharuLogo: React.FC<CharuLogoProps> = ({
  variant = 'on-black',
  size = 'md',
  animated = false,
  snakeAnimated = false,
  pureWhiteIcon = false,
  showCompanySubtitle = false,
  className = '',
}) => {
  const heightClasses: Record<NonNullable<CharuLogoProps['size']>, string> = {
    xs: 'h-5 sm:h-6',
    sm: 'h-7 sm:h-8',
    md: 'h-9 sm:h-10',
    lg: 'h-12 sm:h-14',
    xl: 'h-16 sm:h-20',
    splash: 'h-20 sm:h-24 md:h-28',
  };

  const isLight = variant === 'on-light';
  const isPureWhite = variant === 'white' || pureWhiteIcon;
  const logoSrc = isLight ? LOGO_LIGHT_ASSET_URL : LOGO_ASSET_URL;

  return (
    <div className={`inline-flex flex-col items-center select-none ${className}`}>
      <div
        className={`relative inline-flex items-center justify-center overflow-hidden ${snakeAnimated || animated ? 'animate-logo-float' : ''
          }`}
      >
        <img
          src={logoSrc}
          alt="CHARU — Stylish Living"
          draggable={false}
          className={`${heightClasses[size]} w-auto max-w-full object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)] ${snakeAnimated ? 'animate-logo-reveal' : ''
            } ${isPureWhite ? 'brightness-0 invert' : ''}`}
        />

        {snakeAnimated && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-logo-sheen"
          />
        )}
      </div>

      {showCompanySubtitle && (
        <span
          className={`text-[10px] font-extrabold tracking-[0.22em] uppercase mt-3 text-center ${isLight ? 'text-[#2A1A1B]' : 'text-white/80'
            } ${snakeAnimated ? 'animate-letter-snake' : ''}`}
          style={{ animationDelay: '0.65s' }}
        >
          CHARU CERAMIC INDUSTRIES LTD.
        </span>
      )}
    </div>
  );
};
