import { useState, useEffect } from 'react';
import {
  KeyAlgorithm,
  ValidationMethod,
  CertificateTrackingMode,
  GatewayStatus,
  type Certificate,
  type Gateway,
} from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api, API_BASE_URL } from '../../../config/api';
import { type DiscoveryJob, type DiscoveredInstallation } from '../types';

export function useDiscovery(
  onCertImported?: (cert: Certificate) => void,
  gateways: Gateway[] = [],
) {
  const [discoverySubTab, setDiscoverySubTab] = useState<'jobs' | 'installations'>('jobs');
  const [discoveryJobs, setDiscoveryJobs] = useState<DiscoveryJob[]>(() => {
    try {
      const saved = localStorage.getItem('clm_discovery_jobs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [discoveryInstallations, setDiscoveryInstallations] = useState<DiscoveredInstallation[]>(() => {
    try {
      const saved = localStorage.getItem('clm_discovered_installations');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [showCreateDiscoveryModal, setShowCreateDiscoveryModal] = useState(false);
  const [isScanningDiscovery, setIsScanningDiscovery] = useState(false);

  const authHeaders = () => {
    const token = localStorage.getItem('clm_access_token') || localStorage.getItem('token');
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  useEffect(() => {
    let cancelled = false;
    const loadFromDb = async () => {
      try {
        const [jobsResp, instResp] = await Promise.all([
          fetch(`${API_BASE_URL}/discovery/jobs`, { headers: authHeaders() }),
          fetch(`${API_BASE_URL}/discovery/installations`, { headers: authHeaders() }),
        ]);
        if (!cancelled && jobsResp.ok) {
          const jobs = await jobsResp.json();
          if (Array.isArray(jobs)) {
            setDiscoveryJobs(jobs);
            try { localStorage.setItem('clm_discovery_jobs', JSON.stringify(jobs)); } catch { }
          }
        }
        if (!cancelled && instResp.ok) {
          const insts = await instResp.json();
          if (Array.isArray(insts)) {
            setDiscoveryInstallations(insts);
            try { localStorage.setItem('clm_discovered_installations', JSON.stringify(insts)); } catch { }
          }
        }
      } catch {
        // Keep localStorage cache if offline
      }
    };
    loadFromDb();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTriggerDiscoveryScan = async (jobId?: string) => {
    if (discoveryJobs.length === 0) {
      toast.info('No Scanner Configured', 'Create a discovery scan job with target hostnames first.');
      setShowCreateDiscoveryModal(true);
      return;
    }

    setIsScanningDiscovery(true);
    toast.info('Discovery Scan Triggered', 'Connecting to target endpoints and probing live X.509 TLS sockets...');
    try {
      const job = discoveryJobs.find((j) => j.id === jobId) || discoveryJobs[0];
      if (!job) return;
      const targetList = job.targets
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const portList = job.ports
        .split(',')
        .map((p) => Number(p.trim()))
        .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535);
      const portsToScan = portList.length > 0 ? portList : [443];

      // If job is assigned to an in-VPC Satellite Gateway, dispatch SCAN_NETWORK to that Gateway
      if (job.gateway && job.gateway !== 'INTERNET') {
        const targetGateway = gateways.find(
          (g) => g.name === job.gateway || g.id === job.gateway,
        );
        if (!targetGateway) {
          toast.error('Gateway Not Found', `Selected gateway "${job.gateway}" is no longer enrolled.`);
          return;
        }
        if (targetGateway.status !== GatewayStatus.ONLINE) {
          toast.error('Gateway Offline', `Gateway "${targetGateway.name}" is ${targetGateway.status}. Bring it ONLINE to run an in-VPC scan.`);
          return;
        }

        const token = localStorage.getItem('clm_access_token') || localStorage.getItem('token');
        const resp = await fetch(`${API_BASE_URL}/gateways/${targetGateway.id}/scan-network`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ targets: targetList, ports: portsToScan }),
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          throw new Error(errData.message || 'Failed to queue in-VPC scan on Satellite Gateway');
        }

        setDiscoveryJobs((prev) => {
          const updated = prev.map((j) =>
            j.id === (jobId || job.id)
              ? { ...j, status: 'RUNNING' as const, lastRunAt: new Date().toISOString() }
              : j
          );
          try {
            localStorage.setItem('clm_discovery_jobs', JSON.stringify(updated));
          } catch { }
          return updated;
        });

        toast.success(
          'In-VPC Scan Queued on Gateway',
          `${targetGateway.name} will scan ${targetList.join(', ')} on its next heartbeat and auto-sync discovered certificates to your inventory.`,
        );
        return;
      }

      let foundCount = 0;
      for (const target of targetList) {
        const isCidr = /\/\d{1,2}$/.test(target.trim());
        if (isCidr) {
          toast.info(
            'CIDR Range Not Supported for Direct Probe',
            `Target "${target}" is a CIDR subnet. Enter individual hostnames or IP addresses to probe live TLS certificates.`,
          );
          continue;
        }
        const firstPart = target.replace(/^https?:\/\//i, '').split('/')[0] || '';
        const cleanHost = (firstPart.split(':')[0] || '').trim();
        if (!cleanHost) continue;

            for (const port of portsToScan) {
              try {
                const probeRes = await api.certificates.probe(cleanHost, port);
                if (probeRes) {
                  const newInstall: DiscoveredInstallation = {
                    id: `inst-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                    endpoint: `${probeRes.domain}:${port}`,
                    domain: probeRes.domain,
                    issuer: probeRes.issuer,
                    validUntil: probeRes.notAfter,
                    daysRemaining: probeRes.daysRemaining,
                    gateway: job.gateway || 'Internet Edge',
                    status: 'UNMANAGED',
                  };

                    setDiscoveryInstallations((prev) => {
                      const updated = [newInstall, ...prev.filter((p) => p.endpoint !== newInstall.endpoint)];
                      try {
                        localStorage.setItem('clm_discovered_installations', JSON.stringify(updated));
                      } catch { }
                      return updated;
                    });
                    fetch(`${API_BASE_URL}/discovery/installations`, {
                      method: 'POST',
                      headers: authHeaders(),
                      body: JSON.stringify(newInstall),
                    }).catch(() => {});
                    foundCount++;
                }
              } catch (probeErr: any) {
                toast.info('Endpoint Unreachable', `Could not reach ${cleanHost}:${port} over TLS: ${probeErr.message || 'Connection failed'}`);
              }
            }
          }

          const completedAt = new Date().toISOString();
          setDiscoveryJobs((prev) => {
            const updated = prev.map((j) =>
              j.id === (jobId || job.id)
                  ? { ...j, status: 'IDLE' as const, lastRunAt: completedAt, installationsFound: foundCount }
                  : j
          );
            try {
              localStorage.setItem('clm_discovery_jobs', JSON.stringify(updated));
            } catch { }
            return updated;
          });
          fetch(`${API_BASE_URL}/discovery/jobs/${jobId || job.id}`, {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ status: 'IDLE', lastRunAt: completedAt, installationsFound: foundCount }),
          }).catch(() => {});

          if (foundCount > 0) {
            toast.success('Scan Completed', `Discovered ${foundCount} live TLS certificate(s).`);
          } else {
            toast.info('Scan Finished', 'No live TLS certificates responded on the scanned targets.');
          }
        } catch (err: any) {
          toast.error('Scan Error', err?.message || 'Failed to complete discovery scan.');
        } finally {
          setIsScanningDiscovery(false);
        }
      };

      const handleImportDiscoveredCert = async (inst: DiscoveredInstallation) => {
        try {
          const created = await api.certificates.create({
            domain: inst.domain,
            sans: [inst.domain],
            issuer: inst.issuer,
            keyAlgorithm: KeyAlgorithm.RSA_2048,
            validationMethod: ValidationMethod.DNS_01,
            notAfter: inst.validUntil,
            trackingMode: CertificateTrackingMode.MONITORED,
            autoRenew: false,
          });

          setDiscoveryInstallations((prev) => {
            const updated = prev.map((i) => (i.id === inst.id ? { ...i, status: 'MANAGED' as const } : i));
            try {
              localStorage.setItem('clm_discovered_installations', JSON.stringify(updated));
            } catch { }
            return updated;
          });
          onCertImported?.(created);
          toast.success(
            'Imported to Inventory',
            `Certificate for "${inst.domain}" is now actively tracked in your database inventory.`
          );
        } catch (err: any) {
          toast.error('Import Failed', err?.message || 'Could not import certificate.');
        }
      };

      const handleCreateJob = (job: Omit<DiscoveryJob, 'id' | 'status' | 'installationsFound'>) => {
        const newJob: DiscoveryJob = {
          ...job,
          id: `job-${Date.now()}`,
          status: 'IDLE',
          installationsFound: 0,
          lastRunAt: undefined,
        };
        setDiscoveryJobs((prev) => {
          const updated = [newJob, ...prev];
          try {
            localStorage.setItem('clm_discovery_jobs', JSON.stringify(updated));
          } catch { }
          return updated;
        });
        fetch(`${API_BASE_URL}/discovery/jobs`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(newJob),
        }).catch(() => {});
        setShowCreateDiscoveryModal(false);
        toast.success('Scanner Registered', `Job "${newJob.name}" is armed and ready to scan.`);
      };

      const handleDeleteJob = (jobId: string) => {
        setDiscoveryJobs((prev) => {
          const updated = prev.filter((j) => j.id !== jobId);
          try {
            localStorage.setItem('clm_discovery_jobs', JSON.stringify(updated));
          } catch { }
          return updated;
        });
        fetch(`${API_BASE_URL}/discovery/jobs/${jobId}`, {
          method: 'DELETE',
          headers: authHeaders(),
        }).catch(() => {});
        toast.info('Job Removed', 'Scanner configuration deleted.');
      };

      return {
        discoverySubTab,
        setDiscoverySubTab,
        discoveryJobs,
        discoveryInstallations,
        showCreateDiscoveryModal,
        setShowCreateDiscoveryModal,
        isScanningDiscovery,
        handleTriggerDiscoveryScan,
        handleImportDiscoveredCert,
        handleCreateJob,
        handleDeleteJob,
      };
    }
