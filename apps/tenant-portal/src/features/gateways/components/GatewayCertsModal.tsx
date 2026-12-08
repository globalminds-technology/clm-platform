import React from 'react';
import { Shield, ExternalLink, Calendar, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Modal } from '@clm/ui';
import { type Gateway } from '@clm/shared-types';

interface GatewayCertsModalProps {
  gateway: Gateway | null;
  certificates: any[];
  isLoading: boolean;
  isOpen: boolean;
  onClose: () => void;
  onNavigateToCertificates?: () => void;
}

export const GatewayCertsModal: React.FC<GatewayCertsModalProps> = ({
  gateway,
  certificates,
  isLoading,
  isOpen,
  onClose,
  onNavigateToCertificates,
}) => {
  if (!gateway) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Certificates: ${gateway.name}`}
      description={`${gateway.hostname} (${gateway.ipAddress}) • Status: ${gateway.status}`}
      maxWidth="xl"
    >
      <div className="space-y-4 pt-2">
        <div className="flex items-center justify-between px-1">
          <div>
            <h4 className="text-sm font-bold text-slate-800">
              Discovered & Managed Certificates ({certificates.length})
            </h4>
            <p className="text-xs text-slate-500">
              Certificates automatically inventoried by this gateway daemon or targeted for deployment.
            </p>
          </div>
          {onNavigateToCertificates && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateToCertificates();
              }}
              className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
            >
              <span>Certificates Dashboard</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="p-8 text-center space-y-2">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
            <p className="text-xs text-slate-500 font-medium">Querying gateway certificate inventory...</p>
          </div>
        ) : certificates.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2">
            <Shield className="h-8 w-8 text-slate-400 mx-auto" />
            <div className="text-sm font-bold text-slate-700">No Certificates Linked Yet</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              This gateway is connected and online. Once it scans local X.509 stores, discovers AWS ACM certificates, or deploys a renewed certificate, they will automatically appear here.
            </p>
          </div>
        ) : (
          <div className="border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-slate-50/80 text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">Domain & SANs</th>
                    <th className="py-2.5 px-4">Issuer</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Days Left</th>
                    <th className="py-2.5 px-4">Algorithm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {certificates.map((cert) => (
                    <tr key={cert.id || cert.domain} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <Shield className="h-4 w-4 text-blue-600 shrink-0" />
                          <div>
                            <div className="font-extrabold text-slate-900">{cert.domain}</div>
                            {cert.sans && cert.sans.length > 1 && (
                              <div className="text-[10px] text-slate-400 font-mono">
                                +{cert.sans.length - 1} SANs
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-medium">{cert.issuer || 'Internal CA'}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            cert.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : cert.status === 'EXPIRING_SOON'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {cert.status === 'ACTIVE' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          {cert.status}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800">
                          {cert.daysRemaining !== undefined ? `${cert.daysRemaining} days` : 'N/A'}
                        </div>
                        {cert.notAfter && (
                          <div className="text-[10px] text-slate-400 flex items-center gap-0.5">
                            <Calendar className="h-3 w-3" />
                            {new Date(cert.notAfter).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                        {cert.keyAlgorithm || 'RSA_2048'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
