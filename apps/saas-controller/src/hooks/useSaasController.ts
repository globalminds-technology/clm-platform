import type { NewOrganization } from '../components/shared/AddOrgModal';
import { useState, useEffect, useCallback } from 'react';
import { toast } from '@clm/ui';
import { Permission, type PlanDefinition, type SubscriptionTier } from '@clm/shared-types';
import { useAuth } from '../context/AuthContext';
import { api } from '../config/api';
import type { Organization, Release } from '../types';

export function useSaasController() {
<<<<<<< HEAD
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
=======
  const { can } = useAuth();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [releases, setReleases] = useState<Release[]>([]);
  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [billingOverview, setBillingOverview] = useState<any | null>(null);
  const [regulatoryLogs, setRegulatoryLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const refreshAll = useCallback(async () => {
    setIsLoading(true);
    try {
      // Each owner role sees part of the area: load what it may read, skip the rest.
      const opt = <T,>(ok: boolean, f: () => Promise<T>) => (ok ? f().catch(() => null) : Promise.resolve(null));
      const [tenantsData, releasesData, plansData, billingData, auditData] = await Promise.all([
        opt(can(Permission.TENANT_MANAGE), () => api.admin.listTenants()),
        opt(can(Permission.RELEASE_MANAGE), () => api.gateways.listReleases()),
        opt(can(Permission.PLAN_MANAGE) || can(Permission.TENANT_MANAGE), () => api.plans.list()),
        opt(can(Permission.PLATFORM_BILLING), () => api.admin.getBillingOverview()),
        opt(can(Permission.PLATFORM_ADMIN), () => api.admin.listRegulatoryAudit(150)),
      ]);

      setOrganizations(tenantsData || []);
      setPlans(plansData || []);
      setBillingOverview(billingData || null);
      setRegulatoryLogs(auditData || []);

      const formattedReleases: Release[] = (releasesData || []).map((r: any) => ({
        version: r.version.startsWith('v') ? r.version : `v${r.version}`,
        releasedAt: r.releasedAt ? String(r.releasedAt).split('T')[0] || '' : '',
        channel: r.channel,
        downloadUrl: r.downloadUrl,
        sha256: r.sha256,
        summary: r.summary,
        cvePatches: r.cvePatches || [],
        adoptionRate: r.adoptionRate || '',
      }));
      setReleases(formattedReleases);
    } catch (err: any) {
      toast.error('Failed to Load SaaS Data', err?.message || 'Could not reach control plane API.');
    } finally {
      setIsLoading(false);
    }
  }, [can]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const publishRelease = useCallback(
    async (version: string, summary: string, downloadUrl: string, sha256: string) => {
      const cleanVer = version.replace(/^v/, '').trim();
      await api.gateways.publishRelease({
        version: cleanVer,
        summary: summary.trim(),
        downloadUrl: downloadUrl.trim(),
        sha256: sha256.trim(),
        channel: 'STABLE_ENTERPRISE',
      });
      toast.success('Release Published', `Gateway v${cleanVer} persisted to PostgreSQL.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const approveTenant = useCallback(
    async (tenantId: string) => {
      await api.admin.updateTenantStatus(tenantId, 'ACTIVE');
      toast.success('Tenant Approved', 'Organization status updated to ACTIVE.');
      await refreshAll();
    },
    [refreshAll],
  );

  const updateTenantStatus = useCallback(
    async (tenantId: string, status: string) => {
      await api.admin.updateTenantStatus(tenantId, status);
      toast.success('Status Updated', `Organization status set to ${status}.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const updateTenantTier = useCallback(
    async (tenantId: string, tier: string, maxCertificates?: number, maxGateways?: number) => {
      await api.admin.updateTenantTier(tenantId, { tier, maxCertificates, maxGateways });
      toast.success('Tier & Quotas Updated', `Organization updated to ${tier}.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const createOrganization = useCallback(
    async (org: NewOrganization) => {
      const slug =
        org.slug ||
        org.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      try {
        await api.tenants.create({ ...org, slug });
      } catch (err: any) {
        toast.error('Could Not Create Organization', err?.message || 'The control plane rejected the request.');
        throw err;
      }
      toast.success('Organization Created', `${org.name} was created; the admin can now sign in.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const updatePlan = useCallback(
    async (tier: SubscriptionTier, patch: Partial<PlanDefinition>) => {
      await api.plans.update(tier, patch);
      toast.success('Plan Updated', `${tier} pricing and quotas saved to PostgreSQL.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const createPlan = useCallback(
    async (plan: Partial<PlanDefinition>) => {
      await api.plans.create(plan);
      toast.success('Plan Created', `${plan.name || plan.tier} added to subscription catalog.`);
      await refreshAll();
    },
    [refreshAll],
  );

  const generateInvoices = useCallback(async () => {
    const res = await api.admin.generateBillingInvoices();
    toast.success('Invoices Generated', `Persisted ${res.generatedCount} metered billing invoice(s).`);
    await refreshAll();
  }, [refreshAll]);
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b

  return {
    organizations,
    loadingOrgs,
    releases,
<<<<<<< HEAD
    loadingReleases,
=======
    plans,
    billingOverview,
    regulatoryLogs,
    isLoading,
    refreshAll,
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
    publishRelease,
    approveTenant,
    updateTenantStatus,
    updateTenantTier,
    createOrganization,
<<<<<<< HEAD
    refreshTenants: fetchTenants,
=======
    updatePlan,
    createPlan,
    generateInvoices,
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
  };
}
