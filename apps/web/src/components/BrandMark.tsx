import React, { useId } from 'react';

interface BrandMarkProps {
  className?: string;
}

/**
 * 派序 veriday — 「萌芽对勾矩阵 · Botanical Check-V」
 * 承袭维瑞派（veripaic）四象限几何秩序与四阶生态植物绿，
 * 中央白色负空间 V 芽向右上方伸展为已完成对勾 ✓。
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'h-8 w-8' }) => {
  const clipId = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      role="img"
      aria-label="派序 veriday"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="12" y="12" width="96" height="96" rx="16" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="12" y="12" width="48" height="48" fill="#0F5642" />
        <polygon points="12,60 60,12 60,60" fill="#083B2D" />
        <rect x="60" y="12" width="48" height="48" fill="#1CC086" />
        <polygon points="60,60 108,12 108,60" fill="#0E8B67" />
        <path d="M12 60 A48 48 0 0 1 60 108 H12 Z" fill="#23CA88" />
        <circle cx="84" cy="84" r="24" fill="#64EEB8" />
        <path
          d="M29 44 H42.5 L57 73 L82 24 H96.5 L61.5 92 L61 108 H54 L53.5 92 Z"
          fill="#FFFFFF"
        />
      </g>
    </svg>
  );
};
