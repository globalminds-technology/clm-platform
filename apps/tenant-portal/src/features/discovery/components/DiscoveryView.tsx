import React, { useState } from 'react';
import { Plus, Radio, RefreshCw } from 'lucide-react';
import { Badge, AnimatedPillTabs } from '@clm/ui';
import { type Gateway, type Certificate } from '@clm/shared-types';
import { useDiscovery } from '../hooks/useDiscovery';
import { DiscoveryJobs } from './DiscoveryJobs';
import { InstallationsView } from './InstallationsView';
import { CtLogSurveillance } from './CtLogSurveillance';
import { CreateDiscoveryJobModal } from './CreateDiscoveryJobModal';

interface DiscoveryViewProps {
  gateways: Gateway[];
  onCertImported?: (cert: Certificate) => void;
}

export const DiscoveryView: React.FC<DiscoveryViewProps> = ({
  gateways,
  onCertImported,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'jobs' | 'installations' | 'ctlogs'>('jobs');
  const {
    discoveryJobs,
    discoveryInstallations,
    showCreateDiscoveryModal,
    setShowCreateDiscoveryModal,
    isScanningDiscovery,
    handleTriggerDiscoveryScan,
    handleImportDiscoveredCert,
    handleCreateJob,
    handleDeleteJob,
  } = useDiscovery(onCertImported, gateways);

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-6">
      {/* Discovery Header */}
      <div className="pb-4 border-b border-slate-100 space-y-3">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
                Discovery &amp; Threat Surveillance
              </h3>
              <Badge
                variant="outline"
                className="text-[10px] font-bold text-blue-600 bg-blue-50 border-blue-200 whitespace-nowrap shrink-0"
              >
                Network + Global CT Logs
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Discover unmanaged internal SSL certificates across IP subnets and monitor global public Certificate Transparency logs for shadow IT.
            </p>
          </div>

          {/* Sub-tab Switcher: Jobs | Installations | CT Logs */}
          <AnimatedPillTabs
            options={[
              { value: 'jobs' as const, label: `Network Scanners (${discoveryJobs.length})` },
              { value: 'installations' as const, label: `Discovered Endpoints (${discoveryInstallations.length})` },
              { value: 'ctlogs' as const, label: 'CT Log Surveillance' },
            ]}
            value={activeSubTab}
            onChange={setActiveSubTab}
            className="bg-[#F8FAFC] border border-slate-100 shrink-0"
          />
        </div>

        {/* Primary action — bottom-right of the header block */}
        <div className="flex justify-end">
          {activeSubTab === 'jobs' && (
            <button
              type="button"
              onClick={() => setShowCreateDiscoveryModal(true)}
              className="primary-gradient-btn px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Create Scanner</span>
            </button>
          )}

          {activeSubTab === 'installations' && (
            <button
              type="button"
              onClick={() => handleTriggerDiscoveryScan()}
              disabled={isScanningDiscovery}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isScanningDiscovery ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Radio className="h-4 w-4" />
              )}
              <span>Scan Network Now</span>
            </button>
          )}
        </div>
      </div>

  {/* Discovery Content */ }
{
  activeSubTab === 'jobs' && (
    <DiscoveryJobs
      jobs={discoveryJobs}
      isScanning={isScanningDiscovery}
      onTriggerScan={(jobId) => handleTriggerDiscoveryScan(jobId)}
      onDeleteJob={handleDeleteJob}
    />
  )
}

{
  activeSubTab === 'installations' && (
    <InstallationsView
      installations={discoveryInstallations}
      onImport={handleImportDiscoveredCert}
    />
  )
}

{ activeSubTab === 'ctlogs' && <CtLogSurveillance /> }

{/* Create Job Modal */ }
<CreateDiscoveryJobModal
  isOpen={showCreateDiscoveryModal}
  onClose={() => setShowCreateDiscoveryModal(false)}
  onSubmit={handleCreateJob}
  gateways={gateways}
/>
    </div >
  );
};
