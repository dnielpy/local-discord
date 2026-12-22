import type { CSSProperties } from 'react';
import { ICON_PATHS } from '../assets/iconPaths';

interface IconProps {
  name: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
  tip?: string;
}

export function Icon({ name, size = 24, className, style, tip }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      style={style}
      data-tip={tip}
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] ?? '' }}
    />
  );
}
