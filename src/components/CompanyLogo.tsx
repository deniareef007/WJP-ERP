import { useEffect, useState } from 'react';
import { COMPANY_LOGO_SRC, loadCompanyLogoPng } from '../utils/companyLogo';

interface CompanyLogoProps {
  variant?: 'light' | 'dark';
  crop?: 'full' | 'emblem';
  alt?: string;
  className?: string;
}

export function CompanyLogo({
  variant = 'light',
  crop = 'full',
  alt = 'Logo PT Winata Jaya Packindo',
  className = 'h-12 w-auto',
}: CompanyLogoProps) {
  const [src, setSrc] = useState<string>(COMPANY_LOGO_SRC);

  useEffect(() => {
    let active = true;
    loadCompanyLogoPng({ onDark: variant === 'dark', crop }).then((asset) => {
      if (active) setSrc(asset.dataUrl);
    });
    return () => {
      active = false;
    };
  }, [variant, crop]);

  const aspectClass =
    crop === 'emblem' ? 'aspect-[774/580]' : 'aspect-[774/658]';

  return (
    <img
      src={src}
      alt={alt}
      className={`${aspectClass} object-contain select-none ${className}`}
    />
  );
}
