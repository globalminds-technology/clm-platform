import React, { useState } from 'react';
import { Plus, Lock, List, LayoutGrid } from 'lucide-react';
import { type Gateway, type Tenant } from '@clm/shared-types';
import { GatewayTable } from './GatewayTable';
import { GatewayGrid } from './GatewayGrid';
import { EnrollGatewayModal } from './EnrollGatewayModal';
import { GatewayCertsModal } from './GatewayCertsModal';
import { GatewayDetailsView } from './GatewayDetailsView';
import { SubstationsIntro } from './SubstationsIntro';

interface GatewaysViewProps {
  gateways: Gateway[];
  showEnrollModal: boolean;
  setShowEnrollModal: (open: boolean) => void;
  enrollToken?: string;
  onOpenEnroll: () => void;
  currentTenant: Tenant | null;
  onDeleteGateway: (id: string, name: string) => Promise<void>;
  onDeleteOfflineGateways: () => Promise<void>;
  isDeleting: boolean;
  selectedGatewayForCerts: Gateway | null;
  setSelectedGatewayForCerts: (gw: Gateway | null) => void;
  gatewayCerts: any[];
  isLoadingCerts: boolean;
  loadGatewayCerts: (gw: Gateway) => Promise<void>;
  onNavigateToCertificates?: () => void;
  onRefreshGateways?: () => Promise<void>;
}

export const GatewaysView: React.FC<GatewaysViewProps> = ({
  gateways,
  showEnrollModal,
  setShowEnrollModal,
  enrollToken,
  onOpenEnroll,
  currentTenant,
  onDeleteGateway,
  onDeleteOfflineGateways,
  isDeleting,
  selectedGatewayForCerts,
  setSelectedGatewayForCerts,
  gatewayCerts,
  isLoadingCerts,
  loadGatewayCerts,
  onNavigateToCertificates,
  onRefreshGateways,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedGatewayId, setSelectedGatewayId] = useState<string | null>(null);
  const isPendingApproval = false;

  const selectedGatewayForDetails = selectedGatewayId
    ? gateways.find((g) => g.id === selectedGatewayId) || null
    : null;

  if (selectedGatewayForDetails) {
    return (
      <>
        <GatewayDetailsView
          gateway={selectedGatewayForDetails}
          onBack={() => setSelectedGatewayId(null)}
          onViewCertificates={loadGatewayCerts}
          onDeleteGateway={onDeleteGateway}
          onGatewayUpdated={onRefreshGateways}
        />
        <GatewayCertsModal
          gateway={selectedGatewayForCerts}
          certificates={gatewayCerts}
          isLoading={isLoadingCerts}
          isOpen={!!selectedGatewayForCerts}
          onClose={() => setSelectedGatewayForCerts(null)}
          onNavigateToCertificates={onNavigateToCertificates}
        />
      </>
    );
  }

  // No substation yet: show the intro screen instead of an empty table.
  if (gateways.length === 0) {
    return (
      <>
        <SubstationsIntro onAdd={onOpenEnroll} />
        <EnrollGatewayModal
          isOpen={showEnrollModal}
          onClose={() => setShowEnrollModal(false)}
          enrollToken={enrollToken}
          onDeploymentInitiated={async (gatewayId) => {
            setShowEnrollModal(false);
            await onRefreshGateways?.();
            setSelectedGatewayId(gatewayId);
          }}
        />
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* Zero-Trust Cryptographic Assurance Banner */}
      <div className="bg-white rounded-[24px] soft-card p-4 mr-3 border-l-4 border-l-blue-600 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-extrabold text-[#0F172A]">Zero-Trust Edge Security Active</div>
            <div className="text-[11px] text-slate-500">
              Private keys are generated locally in your VPC (<code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700 font-mono">0600</code> permissions) and never leave your infrastructure.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1">
            0 Keys in Cloud DB
          </span>
        </div>
      </div>

      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
        {/* Header with Title, View Toggles & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-4">
          <div>
            <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
              Enrolled Infrastructure Gateways
            </h3>
            <p className="text-xs text-slate-500">
              Zero-trust agent daemons maintaining outbound tunnels to pull renewal jobs and manage in-VPC certificates.
            </p>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-auto">
            {/* View Mode Toggle: List vs Grid */}
            <div className="inline-flex p-1 bg-slate-100/80 rounded-xl text-slate-500">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === 'table' ? 'bg-white text-blue-600 shadow-sm font-bold' : 'hover:text-slate-800'
                  }`}
                title="List / Table View"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === 'grid' ? 'bg-white text-blue-600 shadow-sm font-bold' : 'hover:text-slate-800'
                  }`}
                title="Card Grid View"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>

            {/* Enroll Button */}
            {isPendingApproval ? (
              <button
                disabled
                title="Action locked: Workspace is under security review"
                className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-80"
              >
                <Lock className="h-4 w-4 text-slate-400" />
                <span>Enroll Gateway (Locked)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenEnroll}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Enroll New Gateway</span>
              </button>
            )}
          </div>
        </div>

        {/* Primary View: Table or Grid */}
        {viewMode === 'table' ? (
          <GatewayTable
            gateways={gateways}
            currentTenant={currentTenant}
            onOpenEnroll={onOpenEnroll}
            onDeleteGateway={onDeleteGateway}
            onDeleteOfflineGateways={onDeleteOfflineGateways}
            onViewCertificates={loadGatewayCerts}
            onViewDetails={(gw) => setSelectedGatewayId(gw.id)}
            isDeleting={isDeleting}
          />
        ) : (
          <GatewayGrid
            gateways={gateways}
            currentTenant={currentTenant}
            onOpenEnroll={onOpenEnroll}
            onDeleteGateway={onDeleteGateway}
            onViewCertificates={loadGatewayCerts}
            onViewDetails={(gw) => setSelectedGatewayId(gw.id)}
          />
        )}

        {/* Gateway Certificates Inspector Modal */}
        <GatewayCertsModal
          gateway={selectedGatewayForCerts}
          certificates={gatewayCerts}
          isLoading={isLoadingCerts}
          isOpen={!!selectedGatewayForCerts}
          onClose={() => setSelectedGatewayForCerts(null)}
          onNavigateToCertificates={onNavigateToCertificates}
        />

        {/* Enrollment Wizard Modal */}
        <EnrollGatewayModal
          isOpen={showEnrollModal}
          onClose={() => setShowEnrollModal(false)}
          enrollToken={enrollToken}
          onDeploymentInitiated={async (gatewayId) => {
            setShowEnrollModal(false);
            await onRefreshGateways?.();
            setSelectedGatewayId(gatewayId);
          }}
        />
      </div>
    </div>
  );
};
