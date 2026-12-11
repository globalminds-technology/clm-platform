import { useState, useEffect, useCallback } from 'react';
import { toast } from '@clm/ui';
import { Permission, type PlanDefinition, type SubscriptionTier } from '@clm/shared-types';
import { useAuth } from '../context/AuthContext';
import { api } from '../config/api';
import type { Organization, Release } from '../types';

export function useSaasController() {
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
        opt(can(Permission.PLAN_MANAGE), () => api.plans.list()),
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
        cvePatches:
          r.cvePatches && r.cvePatches.length > 0
            ? r.cvePatches
            : ['Upstream security synced'],
        adoptionRate: r.adoptionRate || 'Rolling out',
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
    async (name: string, slug: string, tier: string) => {
      const cleanSlug =
        slug?.trim() ||
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      await api.tenants.create({
        name: name.trim(),
        slug: cleanSlug,
        tier: tier as SubscriptionTier,
        adminEmail: `admin@${cleanSlug}.com`,
        adminFirstName: 'Organization',
        adminLastName: 'Admin',
      });
      toast.success('Organization Provisioned', `${name.trim()} created in PostgreSQL.`);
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

  return {
    organizations,
    releases,
    plans,
    billingOverview,
    regulatoryLogs,
    isLoading,
    refreshAll,
    publishRelease,
    approveTenant,
    updateTenantStatus,
    updateTenantTier,
    createOrganization,
    updatePlan,
    createPlan,
    generateInvoices,
  };
}
