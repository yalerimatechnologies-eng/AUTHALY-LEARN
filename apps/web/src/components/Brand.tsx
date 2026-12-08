import React, { useEffect, useState } from 'react';
import { DEFAULT_LOGO, footerLines, logoSrc, useSiteConfig, type FooterPlace } from '../services/siteConfig';

// The application name, logo and footer come from what the owner published. Nothing here is typed into a screen,
// so changing the brand in the Owner's Portal changes every screen that uses these.

export const BrandLogo: React.FC<{ className?: string; width?: number; height?: number; alt?: string; draggable?: boolean }> = ({ className, width, height, alt, draggable }) => {
  const { brand } = useSiteConfig();
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [brand.logo]);
  return <img src={broken ? DEFAULT_LOGO : logoSrc(brand)} alt={alt ?? ''} width={width} height={height} draggable={draggable} className={className} onError={() => setBroken(true)} />;
};

export const useBrandName = (): string => useSiteConfig().brand.name;

export const BrandName: React.FC<{ className?: string }> = ({ className }) => <span className={className}>{useBrandName()}</span>;

export const BrandFooter: React.FC<{ place: FooterPlace; className?: string }> = ({ place, className }) => {
  const { brand } = useSiteConfig();
  if (!brand.footer.show[place]) return null;
  const f = footerLines(brand);
  return (
    <div className={className} data-testid={`footer-${place}`}>
      <p>{f.powered}</p>
      <p>{f.copyright}</p>
    </div>
  );
};
