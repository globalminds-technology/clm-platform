import { useState, useEffect, useCallback } from 'react';
import { api } from '../config/api';
import type { Organization, Release } from '../types';

export function useSaasController() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loadingOrgs, setLoadingOrgs] = useState<boolean>(true);
  const [releases, setReleases] = useState<Release[]>([]);
  const [loadingReleases, setLoadingReleases] = useState<boolean>(true);

  // Helper to map backend tenant / metrics data to UI Organization model
  const mapTenantToOrg = (t: any): Organization => {
    let mrr = '$0/mo';
    if (t.tier === 'ENTERPRISE') mrr = '$1,299/mo';
    else if (t.tier === 'PROFESSIONAL') mrr = '$599/mo';
    else if (t.tier === 'AWS_MARKETPLACE_PAYGO') mrr = '$299/mo';
    else if (t.tier === 'COMMUNITY') mrr = '$0/mo';
    else if (t.tier === 'ENTERPRISE_PLUS') mrr = '$4,800/mo';

    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      tier: t.tier,
      status: t.status,
      activeCerts: t.currentCertificates ?? 0,
      activeGateways: t.currentGateways ?? 0,
      mrr,
      joinedAt: t.createdAt ? t.createdAt.split('T')[0] : new Date().toISOString().split('T')[0],
    };
  };

  const fetchTenants = useCallback(async () => {
    setLoadingOrgs(true);
    try {
      // First try to fetch aggregated metrics which provides cert and gateway counts
      const metrics = await api.tenants.getMetrics().catch(() => null);
      if (metrics && Array.isArray(metrics.usageByTenant) && metrics.usageByTenant.length > 0) {
        setOrganizations(metrics.usageByTenant.map(mapTenantToOrg));
        return;
      }

      // Fallback to basic list if metrics is empty or not supported
      const rawTenants = await api.tenants.list();
      if (Array.isArray(rawTenants)) {
        setOrganizations(
          rawTenants.map((t: any) => ({
            id: t.id,
            name: t.name,
            slug: t.slug,
            tier: t.tier,
            status: t.status,
            activeCerts: 0,
            activeGateways: 0,
            mrr: t.tier === 'ENTERPRISE' ? '$1,299/mo' : t.tier === 'PROFESSIONAL' ? '$599/mo' : '$0/mo',
            joinedAt: t.createdAt ? t.createdAt.split('T')[0] : new Date().toISOString().split('T')[0],
          }))
        );
      }
    } catch (err: any) {
      console.warn('Could not load tenants from backend:', err);
    } finally {
      setLoadingOrgs(false);
    }
  }, []);

  // Fetch tenants and releases from backend on mount
  useEffect(() => {
    fetchTenants();
  }, [fetchTenants]);

  useEffect(() => {
    setLoadingReleases(true);
    api.gateways.listReleases()
      .then((serverReleases: any[]) => {
        if (serverReleases && serverReleases.length > 0) {
          const formatted: Release[] = serverReleases.map((r: any) => ({
            version: r.version?.startsWith('v') ? r.version : `v${r.version}`,
            releasedAt: r.releasedAt ? r.releasedAt.split('T')[0] : new Date().toISOString().split('T')[0],
            channel: r.channel || 'STABLE_ENTERPRISE',
            downloadUrl: r.downloadUrl || '',
            sha256: r.sha256 || '',
            summary: r.summary || '',
            cvePatches: r.cvePatches && r.cvePatches.length > 0 ? r.cvePatches : [],
            adoptionRate: r.adoptionRate || '0%',
          }));
          setReleases(formatted);
        }
      })
      .catch((err: any) => {
        console.warn('Could not load releases from backend:', err);
      })
      .finally(() => {
        setLoadingReleases(false);
      });
  }, []);

  // Publish a new gateway release
  const publishRelease = useCallback(async (data: {
    version: string;
    summary: string;
    channel?: 'STABLE_ENTERPRISE' | 'BETA' | 'SECURITY_CRITICAL';
    sha256?: string;
    downloadUrl?: string;
    cvePatches?: string[];
  }) => {
    const cleanVer = data.version.replace(/^v/, '');
    try {
      const published = await api.gateways.publishRelease({
        version: cleanVer,
        summary: data.summary,
        channel: data.channel || 'STABLE_ENTERPRISE',
        sha256: data.sha256,
        downloadUrl: data.downloadUrl,
        cvePatches: data.cvePatches,
      });
      if (published) {
        const newRel: Release = {
          version: published.version?.startsWith('v') ? published.version : `v${published.version}`,
          releasedAt: published.releasedAt ? (published.releasedAt.split('T')[0] ?? '') : (new Date().toISOString().split('T')[0] ?? ''),
          channel: published.channel || 'STABLE_ENTERPRISE',
          downloadUrl: published.downloadUrl || '',
          sha256: published.sha256 || '',
          summary: published.summary || data.summary,
          cvePatches: published.cvePatches || [],
          adoptionRate: published.adoptionRate || '0%',
        };
        setReleases((prev) => [newRel, ...prev]);
        return;
      }
    } catch (err) {
      console.warn('Backend publish release notice:', err);
      throw err;
    }
  }, []);

  // Approve a pending tenant via real backend API
  const approveTenant = useCallback(async (tenantId: string) => {
    try {
      await api.tenants.updateStatus(tenantId, 'ACTIVE');
      setOrganizations((prev) =>
        prev.map((org) => (org.id === tenantId ? { ...org, status: 'ACTIVE' } : org))
      );
    } catch (err) {
      console.error('Failed to update tenant status:', err);
    }
  }, []);

  // Create a new organization via real backend API
  const createOrganization = useCallback(async (data: {
    name: string;
    slug: string;
    tier: any;
    adminEmail?: string;
    adminFirstName?: string;
    adminLastName?: string;
  }) => {
    const normalizedSlug = data.slug || data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const created = await api.tenants.create({
      name: data.name,
      slug: normalizedSlug,
      tier: data.tier,
      adminEmail: data.adminEmail || `admin@${normalizedSlug}.internal`,
      adminFirstName: data.adminFirstName || 'Admin',
      adminLastName: data.adminLastName || 'User',
    });

    if (created) {
      await fetchTenants();
    }
  }, [fetchTenants]);

  return {
    organizations,
    loadingOrgs,
    releases,
    loadingReleases,
    publishRelease,
    approveTenant,
    createOrganization,
    refreshTenants: fetchTenants,
  };
}
