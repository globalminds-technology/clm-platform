import React from 'react';
import digicert from '../../../assets/integrations/digicert.svg';
import sectigo from '../../../assets/integrations/sectigo.svg';
import globalsign from '../../../assets/integrations/globalsign.svg';
import godaddy from '../../../assets/integrations/godaddy.svg';
import sslstore from '../../../assets/integrations/sslstore.png';
import emsign from '../../../assets/integrations/emsign.png';
import namecheap from '../../../assets/integrations/namecheap.svg';
import letsencrypt from '../../../assets/integrations/letsencrypt.svg';
import zerossl from '../../../assets/integrations/zerossl.png';
import buypass from '../../../assets/integrations/buypass.png';
import telia from '../../../assets/integrations/telia.png';
import microsoft from '../../../assets/integrations/microsoft.svg';
import aws from '../../../assets/integrations/aws.svg';
import azure from '../../../assets/integrations/azure.svg';
import vault from '../../../assets/integrations/vault.svg';
import kubernetes from '../../../assets/integrations/kubernetes.svg';
import googlecloud from '../../../assets/integrations/googlecloud.svg';

/**
 * Official provider logos (from each vendor's own site or the Simple Icons set), stored
 * in src/assets/integrations so nothing is loaded from outside at runtime.
 * `dark` puts a logo on a dark tile when the mark is light (e.g. HashiCorp Vault's yellow).
 */
const LOGOS: Record<string, { src: string; alt: string; dark?: boolean; pixelated?: boolean }> = {
  digicert: { src: digicert, alt: 'DigiCert' },
  sectigo: { src: sectigo, alt: 'Sectigo' },
  globalsign: { src: globalsign, alt: 'GlobalSign' },
  godaddy: { src: godaddy, alt: 'GoDaddy' },
  sslstore: { src: sslstore, alt: 'The SSL Store', pixelated: true },
  emsign: { src: emsign, alt: 'emSign' },
  namecheap: { src: namecheap, alt: 'Namecheap' },
  letsencrypt: { src: letsencrypt, alt: "Let's Encrypt" },
  zerossl: { src: zerossl, alt: 'ZeroSSL' },
  buypass: { src: buypass, alt: 'Buypass' },
  telia: { src: telia, alt: 'Telia' },
  msca: { src: microsoft, alt: 'Microsoft' },
  aws: { src: aws, alt: 'Amazon Web Services' },
  azure: { src: azure, alt: 'Microsoft Azure' },
  vault: { src: vault, alt: 'HashiCorp Vault', dark: true },
  kubernetes: { src: kubernetes, alt: 'Kubernetes' },
  gcp: { src: googlecloud, alt: 'Google Cloud' },
};

export const BrandLogo: React.FC<{ type: string; className?: string }> = ({ type, className = 'w-10 h-10' }) => {
  const logo = LOGOS[type];

  if (logo) {
    return (
      <div
        className={`${className} rounded-2xl flex items-center justify-center p-2 shrink-0 border ${
          logo.dark ? 'bg-black border-black' : 'bg-white border-slate-200/80'
        }`}
      >
        <img
          src={logo.src}
          alt={logo.alt}
          loading="lazy"
          draggable={false}
          className="max-w-full max-h-full object-contain"
          style={logo.pixelated ? { imageRendering: 'pixelated', width: '70%', height: '70%' } : undefined}
        />
      </div>
    );
  }

  if (type === 'oci') {
    // Oracle's mark: a red rounded ring.
    return (
      <div className={`${className} rounded-2xl bg-white border border-slate-200/80 flex items-center justify-center p-2 shrink-0`}>
        <svg viewBox="0 0 32 20" className="w-full h-full" role="img" aria-label="Oracle">
          <rect x="2.5" y="2.5" width="27" height="15" rx="7.5" fill="none" stroke="#C74634" strokeWidth="4" />
        </svg>
      </div>
    );
  }

  if (type === 'custom_acme') {
    return (
      <div className={`${className} rounded-2xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center p-2 shrink-0 text-slate-500`}>
        <svg viewBox="0 0 24 24" fill="none" className="w-full h-full" stroke="currentColor" strokeWidth="2.5" aria-label="Custom ACME">
          <path d="M12 5v14M5 12h14" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  // Unknown provider: a neutral lock.
  return (
    <div className={`${className} rounded-2xl bg-brand-gradient text-white flex items-center justify-center p-2 shrink-0`}>
      <svg viewBox="0 0 24 24" fill="none" className="w-full h-full" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      </svg>
    </div>
  );
};
