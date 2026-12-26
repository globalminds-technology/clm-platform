import type { ChecklistItem } from '@clm/shared-types';
import { HAND_OVER_PROFILES } from '../certificates/coverage';

export interface ChecklistPlacement {
  label: string;
  profile: string;
  /** Null when no substation is chosen, or the chosen one was removed. */
  substation: { name: string; online: boolean; canReceiveKeys: boolean } | null;
}

export interface ChecklistIssuer {
  /** False when the CA integration was removed or its settings do not work. */
  usable: boolean;
  /** Key stays with the cloud provider, so it can never be installed on a substation. */
  cloudOnly: boolean;
  /** Issues the key itself, so the key must be encrypted for the substation. */
  sendsKey: boolean;
  /** Public CAs check that you own the domain. */
  isPublic: boolean;
  /** ACME has no waiting step: without automatic DNS the order fails. */
  isAcme: boolean;
}

export interface ChecklistFacts {
  placements: ChecklistPlacement[];
  /** Omitted for an import, which no CA is asked to issue. */
  issuer?: ChecklistIssuer;
  /** Names no active DNS account covers. */
  uncoveredNames: string[];
  /** Older setups publish DNS records through a cloud account instead. */
  hasCloudAccount: boolean;
  applyMode: string;
  /** The certificate arrives with its private key (import). */
  importsKey?: boolean;
  renewalNeedsApproval: boolean;
  /** Set when the owner keeps the key: no substation is involved, and every renewal repeats their CSR. */
  csr?: 'SAVED' | 'MISSING';
  /** The key stays in the CA's cloud: no substation is involved. */
  cloudTarget?: boolean;
  /** No request to approve: a person must start a paid renewal. */
  startsByHand?: boolean;
}

/** What must be in place for a certificate that lives on substations. */
export function substationChecklist(f: ChecklistFacts): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const add = (id: string, state: ChecklistItem['state'], label: string, detail?: string) => items.push({ id, state, label, detail });

  if (f.cloudTarget && !f.issuer?.cloudOnly) {
    add('issuer', 'TODO', 'Connect a cloud CA', 'For example AWS Certificate Manager or Google Certificate Manager. Connect it under Integrations.');
  } else if (f.csr && f.issuer && (f.issuer.cloudOnly || f.issuer.sendsKey)) {
    add('issuer', 'TODO', 'Choose a CA that signs your CSR', 'This CA makes the private key itself.');
  } else if (f.issuer?.cloudOnly && !f.cloudTarget) {
    add('issuer', 'TODO', 'Choose a CA that can issue to a server', 'This CA keeps the private key in its own cloud, so the certificate cannot be installed on a substation.');
  } else if (f.issuer) {
    add('issuer', f.issuer.usable ? 'DONE' : 'TODO', f.issuer.usable ? 'Certificate authority connected' : 'Reconnect the certificate authority',
      f.issuer.usable ? undefined : 'This CA is no longer connected, or its settings do not work. Check it under Integrations.');
  }

  if (f.csr === 'MISSING') add('csr', 'TODO', 'Paste a CSR from your server', 'Your server makes the key and the CSR. The key stays there.');
  else if (f.csr) add('csr', 'DONE', 'CSR from your server saved', 'Each renewal uses the same private key, which stays on your server.');
  else if (!f.placements.length && !f.cloudTarget) add('placement', 'TODO', 'Choose a substation', 'CertFlow needs a substation to create the key and install the certificate.');
  const seen = new Set<string>();
  const needsKey = f.importsKey || !!f.issuer?.sendsKey;
  for (const p of f.placements) {
    if (!p.substation) {
      add(`substation:${p.label}`, 'TODO', `Choose a substation for ${p.label || 'this placement'}`, 'None is chosen, or the one it used was removed.');
      continue;
    }
    if (seen.has(p.substation.name)) continue;
    seen.add(p.substation.name);
    add(`substation:${p.label}`, p.substation.online ? 'DONE' : 'TODO', p.substation.online ? `Substation ${p.substation.name} is online` : `Bring substation ${p.substation.name} online`,
      p.substation.online ? undefined : 'It is not reporting in. Start it, or check it under Substations.');
    if (needsKey && !p.substation.canReceiveKeys) {
      add(`key:${p.label}`, 'TODO', `Update substation ${p.substation.name}`, 'It cannot receive private keys yet, because it has not sent its encryption key.');
    }
  }

  if (f.issuer?.usable && f.issuer.isPublic) {
    if (!f.uncoveredNames.length) add('dns', 'DONE', 'DNS account covers the domain');
    else {
      const names = `${f.uncoveredNames.slice(0, 3).join(', ')}${f.uncoveredNames.length > 3 ? ` and ${f.uncoveredNames.length - 3} more` : ''}`;
      if (f.issuer.isAcme && !f.hasCloudAccount) add('dns', 'TODO', 'Connect a DNS account', `The CA checks that you own ${names}. Connect its DNS under Issuance & ACME.`);
      else add('dns', 'PERSON', 'You may need to add a DNS record', `No connected DNS account covers ${names}, so the CA's ownership check may need a record added by hand.`);
    }
  }

  if (f.renewalNeedsApproval) {
    add('approval', 'PERSON', f.startsByHand ? 'Someone starts each renewal' : 'Someone approves each renewal',
      f.startsByHand ? 'This CA charges for each certificate. CertFlow sends a notice when it is time.' : 'CertFlow asks the approvers and reminds them before the certificate expires.');
  }
  if (f.cloudTarget) {
    add('by-hand', 'PERSON', 'Someone starts each renewal', 'CertFlow sends a notice when it is time. Some clouds also renew by themselves.');
    add('attach', 'PERSON', 'Someone connects it to the cloud service', 'For example a load balancer. Do this in the cloud console.');
  } else if (f.csr) add('install', 'PERSON', 'Someone installs each certificate', 'CertFlow sends a notice when it is ready. Download the PEM bundle and put it on your server.');
  else if (f.applyMode === 'MANUAL') add('apply', 'PERSON', 'Someone presses Apply', 'New certificates wait under Requests, Ready to deploy.');
  if (f.placements.some(p => HAND_OVER_PROFILES.includes(p.profile))) {
    add('files', 'PERSON', 'Someone points the service at the certificate', 'CertFlow only puts the certificate on the server for this profile. Reload the service yourself.');
  }
  return items;
}
