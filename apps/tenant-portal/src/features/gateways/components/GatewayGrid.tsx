import React, { useState } from 'react';
import { Server, Plus, Lock, Shield, Trash2, ExternalLink, Eye } from 'lucide-react';
import { GatewayStatus, TenantStatus, type Gateway, type Tenant } from '@clm/shared-types';
import { StatusBadge, ConfirmDialog, toast } from '@clm/ui';
import { api } from '../../../config/api';

interface GatewayGridProps {
  gateways: Gateway[];
  currentTenant: Tenant | null;
  onOpenEnroll: () => void;
  onDeleteGateway?: (id: string, name: string) => Promise<void>;
  onViewCertificates?: (gateway: Gateway) => void;
  onViewDetails?: (gateway: Gateway) => void;
}

export const GatewayGrid: React.FC<GatewayGridProps> = ({
  gateways,
  currentTenant,
  onOpenEnroll,
  onDeleteGateway,
  onViewCertificates,
  onViewDetails,
}) => {
  const [gatewayToDelete, setGatewayToDelete] = useState<Gateway | null>(null);
  const isPendingApproval = currentTenant?.status === TenantStatus.PENDING_APPROVAL;

  if (gateways.length === 0) {
    return (
      <div className="p-12 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
        <div className="h-12 w-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
          <Server className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <div className="font-extrabold text-sm text-[#0F172A]">No Gateways Enrolled</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Your workspace does not have any active satellite daemons connected. Click below to enroll your first gateway.
          </p>
        </div>
        {isPendingApproval ? (
          <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 text-slate-400 text-xs font-bold border border-slate-200 cursor-not-allowed">
            <Lock className="h-4 w-4 text-slate-400" />
            <span>Enrollment Locked During Review</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenEnroll}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Enroll Gateway Daemon</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {gateways.map((gw) => {
          const isOnline = gw.status === GatewayStatus.ONLINE;
          const certCount = gw.managedCertsCount ?? 0;

          return (
            <div
              key={gw.id}
              className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-100 hover:border-slate-200 transition-all space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`h-9 w-9 rounded-xl flex items-center justify-center font-bold ${isOnline ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'
                      }`}
                  >
                    <Server className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-extrabold text-sm text-[#0F172A] flex items-center gap-1.5">
                      {onViewDetails ? (
                        <button
                          type="button"
                          onClick={() => onViewDetails(gw)}
                          className="hover:text-blue-600 transition-colors cursor-pointer text-left"
                        >
                          {gw.name}
                        </button>
                      ) : (
                        <span>{gw.name}</span>
                      )}
                      {isOnline && (
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-400">{gw.hostname}</div>
                  </div>
                </div>
                <StatusBadge
                  variant={isOnline ? 'healthy' : 'critical'}
                  label={gw.status}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200/60 font-medium">
                <div>
                  <span className="text-slate-400">IP Address: </span>
                  <span className="font-mono text-slate-700">
                    {gw.ipAddress && gw.ipAddress !== '0.0.0.0' ? gw.ipAddress : 'Pending'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Agent Version: </span>
                  <span className="text-slate-700">
                    {gw.version && gw.version !== 'unknown' ? `v${gw.version}` : 'Pending'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Heartbeat: </span>
                  <span className="text-emerald-600 font-bold">
                    {gw.lastHeartbeatAt ? new Date(gw.lastHeartbeatAt).toLocaleTimeString() : 'Never'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Targets: </span>
                  <span className="text-slate-700">{gw.targetTypesSupported?.join(', ') || 'N/A'}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200/40 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  {onViewDetails && (
                    <button
                      type="button"
                      onClick={() => onViewDetails(gw)}
                      className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all flex items-center gap-1 cursor-pointer"
                      title="View Gateway Details & Releases"
                    >
                      <Eye className="h-3 w-3 text-slate-600" />
                      <span>Details</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.auth.createGatewayJumpToken({
                          gatewayId: gw.id,
                          gatewayHost: gw.ipAddress || 'localhost',
                          gatewayPort: 8080,
                        });
                        toast.success('SSO Jump Initiated', `Opening Edge Gateway Console for ${gw.name}`);
                        window.open(res.jumpUrl, '_blank');
                      } catch (err: any) {
                        toast.error('SSO Jump Failed', err?.message || 'Could not generate SSO jump token');
                      }
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 transition-all flex items-center gap-1 cursor-pointer"
                    title="1-Click SSO Jump into Edge Gateway Console"
                  >
                    <ExternalLink className="h-3 w-3 text-indigo-600" />
                    <span>Edge Console (SSO)</span>
                  </button>
                  {onViewCertificates ? (
                    <button
                      type="button"
                      onClick={() => onViewCertificates(gw)}
                      className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-bold cursor-pointer"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      <span>{certCount} Certs</span>
                    </button>
                  ) : (
                    <span className="text-slate-400">{certCount} Certs</span>
                  )}
                </div>

                {onDeleteGateway && (
                  <button
                    type="button"
                    onClick={() => setGatewayToDelete(gw)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title={`Delete ${gw.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        isOpen={!!gatewayToDelete}
        onClose={() => setGatewayToDelete(null)}
        onConfirm={async () => {
          if (gatewayToDelete && onDeleteGateway) {
            await onDeleteGateway(gatewayToDelete.id, gatewayToDelete.name);
            setGatewayToDelete(null);
          }
        }}
        title="Delete Satellite Gateway"
        description={`Are you sure you want to remove "${gatewayToDelete?.name}"? If this daemon is currently running, it will disconnect.`}
        confirmLabel="Delete Gateway"
        variant="danger"
      />
    </>
      );
};
