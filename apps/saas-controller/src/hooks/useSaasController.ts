import { useState, useEffect, useCallback } from 'react';
import { api } from '../config/api';
import type { Organization, Release } from '../types';

const INITIAL_ORGANIZATIONS: Organization[] = [
  { id: '00000000-0000-0000-0000-000000000001', name: 'Acme Financial Global', slug: 'acme-fin', tier: 'ENTERPRISE_PLUS', status: 'ACTIVE', activeCerts: 42, activeGateways: 2, mrr: '$4,800/mo', joinedAt: '2026-08-14' },
  { id: '00000000-0000-0000-0000-000000000002', name: 'Starlight Bio-Health', slug: 'starlight', tier: 'COMMERCIAL', status: 'ACTIVE', activeCerts: 29, activeGateways: 1, mrr: '$1,950/mo', joinedAt: '2026-09-02' },
  { id: '00000000-0000-0000-0000-000000000003', name: 'Nordic Logistics AS', slug: 'nordic-logistics', tier: 'ENTERPRISE', status: 'PENDING_APPROVAL', activeCerts: 0, activeGateways: 0, mrr: '$3,200/mo', joinedAt: '2026-11-21' },
  { id: '00000000-0000-0000-0000-000000000004', name: 'Apex Retail Tech', slug: 'apex-retail', tier: 'STARTER_PAYG', status: 'ACTIVE', activeCerts: 12, activeGateways: 1, mrr: '$450/mo', joinedAt: '2026-10-15' },
];

const INITIAL_RELEASES: Release[] = [
  {
    version: 'v1.2.0',
    releasedAt: '2026-11-18',
    channel: 'STABLE_ENTERPRISE',
    downloadUrl: 'https://cdn.clm.platform/bin/gateway/v1.2.0/gateway-linux-amd64.tar.gz',
    sha256: '9f83a48e89b21f92e817d8487219830219830192830198230918230918230918',
    summary: 'Post-Quantum ML-KEM/ML-DSA suites, AWS IAM cross-account provider SDK update, Envoy/Traefik reload adapters.',
    cvePatches: ['CVE-2026-2189 (OpenSSL 3.3.4)', 'CVE-2026-1082 (Go 1.23 runtime)'],
    adoptionRate: '75%',
  },
  {
    version: 'v1.1.0',
    releasedAt: '2026-10-05',
    channel: 'MAINTENANCE',
    downloadUrl: 'https://cdn.clm.platform/bin/gateway/v1.1.0/gateway-linux-amd64.tar.gz',
    sha256: 'a12b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b',
    summary: 'Baseline satellite daemon with local X.509 discovery, NGINX pre-flight checks, 30s heartbeat beacon.',
    cvePatches: ['Baseline stable release'],
    adoptionRate: '25%',
  },
];

export function useSaasController() {
  const [organizations, setOrganizations] = useState<Organization[]>(INITIAL_ORGANIZATIONS);
  const [releases, setReleases] = useState<Release[]>(INITIAL_RELEASES);

  // Fetch releases from the backend on mount
  useEffect(() => {
    api.gateways.listReleases()
      .then((serverReleases: any[]) => {
        if (serverReleases && serverReleases.length > 0) {
          const formatted: Release[] = serverReleases.map((r: any) => ({
            version: r.version.startsWith('v') ? r.version : `v${r.version}`,
            releasedAt: r.releasedAt ? r.releasedAt.split('T')[0] : '2026-11-20',
            channel: r.channel,
            downloadUrl: r.downloadUrl,
            sha256: r.sha256,
            summary: r.summary,
            cvePatches: r.cvePatches && r.cvePatches.length > 0 ? r.cvePatches : ['Upstream security synced'],
            adoptionRate: r.adoptionRate || 'Rolling out',
          }));
          setReleases(formatted);
        }
      })
      .catch((err: any) => {
        console.warn('Could not load releases from backend:', err);
      });
  }, []);

  // Publish a new gateway release
  const publishRelease = useCallback(async (version: string, summary: string) => {
    const cleanVer = version.replace(/^v/, '');
    const releaseObj: Release = {
      version,
      releasedAt: new Date().toISOString().split('T')[0] ?? '',
      channel: 'STABLE_ENTERPRISE',
      downloadUrl: `https://cdn.clm.platform/bin/gateway/${version}/gateway-linux-amd64.tar.gz`,
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      summary: summary || 'Automated customer VPC stack provisioner, F5 BIG-IP deployer, 45-day short lifespan automation.',
      cvePatches: ['Upstream security advisories synced'],
      adoptionRate: '0%',
    };

    try {
      await api.gateways.publishRelease({
        version: cleanVer,
        summary: releaseObj.summary,
        channel: 'STABLE_ENTERPRISE',
      });
    } catch (err) {
      console.warn('Backend publish release notice:', err);
    }

    setReleases((prev) => [releaseObj, ...prev]);
  }, []);

  // Approve a pending tenant
  const approveTenant = useCallback((tenantId: string) => {
    setOrganizations((prev) =>
      prev.map((org) => (org.id === tenantId ? { ...org, status: 'ACTIVE' } : org))
    );
  }, []);

  // Create a new organization
  const createOrganization = useCallback((name: string, slug: string, tier: string) => {
    const newOrg: Organization = {
      id: `00000000-0000-0000-0000-${Date.now().toString().slice(-12)}`,
      name,
      slug: slug || name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      tier,
      status: 'ACTIVE',
      activeCerts: 0,
      activeGateways: 0,
      mrr: tier === 'ENTERPRISE_PLUS' ? '$4,800/mo' : tier === 'ENTERPRISE' ? '$3,200/mo' : '$1,950/mo',
      joinedAt: new Date().toISOString().split('T')[0] ?? '',
    };
    setOrganizations((prev) => [newOrg, ...prev]);
  }, []);

  return {
    organizations,
    releases,
    publishRelease,
    approveTenant,
    createOrganization,
  };
}
