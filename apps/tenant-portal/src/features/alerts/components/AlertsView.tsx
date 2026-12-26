import React, { useState, useEffect } from 'react';
import {
  Bell,
  Send,
  AlertTriangle,
  Clock,
  Mail,
  Activity,
  ShieldAlert,
  CheckCircle2,
  Settings,
  RefreshCw,
  Check,
  Lock,
} from 'lucide-react';
import { CertificateTrackingMode, CertStatus, type Certificate } from '@clm/shared-types';
import { toast, CornerPreview } from '@clm/ui';
import { useAuth } from '../../../context/AuthContext';
import { api } from '../../../config/api';
import { AlertsExample } from './AlertsExample';

interface AlertsViewProps {
  certs: Certificate[];
  onRenewCert: (cert: Certificate) => void;
  onCertUpdated?: (cert: Certificate) => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  certs,
  onRenewCert,
  onCertUpdated,
}) => {
  const { can, currentUser, currentTenant } = useAuth();
  const canManagePolicy = can('managePolicy');
  const canRenew = can('deploy');

  const [alertRecipientEmail, setAlertRecipientEmail] = useState(currentUser?.email || '');
  const [slackWebhookUrl, setSlackWebhookUrl] = useState('');
  const [alertThresholdDays, setAlertThresholdDays] = useState(7);

  useEffect(() => {
    if (!currentTenant?.id) return;
    api.tenants
      .getMySettings()
      .then((settings) => {
        if (settings.alertRecipientEmail) {
          setAlertRecipientEmail(settings.alertRecipientEmail);
        }
        if (settings.slackWebhookUrl !== undefined) {
          setSlackWebhookUrl(settings.slackWebhookUrl);
        }
        if (settings.alertThresholdDays && settings.alertThresholdDays > 0) {
          setAlertThresholdDays(settings.alertThresholdDays);
        }
      })
      .catch(() => {
        // Keep defaults if settings fetch fails
      });
  }, [currentTenant?.id]);
  const [isSendingTestAlert, setIsSendingTestAlert] = useState(false);
  const [isSavingAlertConfig, setIsSavingAlertConfig] = useState(false);
  const [selectedCertIds, setSelectedCertIds] = useState<string[]>([]);
  const [isApprovingBulk, setIsApprovingBulk] = useState(false);
  const [approvingCertId, setApprovingCertId] = useState<string | null>(null);

  const handleSendTestAlert = async () => {
    setIsSendingTestAlert(true);
    try {
      const res = await api.scheduler.sendTestAlert({
        recipientEmail: alertRecipientEmail.trim(),
        webhookUrl: slackWebhookUrl.trim(),
      });
      const anySent = res.email.sent || res.chat.sent;
      if (anySent && (res.email.sent || !res.email.recipients.length) && (res.chat.sent || !res.chat.kind)) {
        toast.success('Test Alert Sent', res.message);
      } else if (anySent) {
        toast.warning('Test Alert Partly Sent', res.message);
      } else {
        toast.error('Test Alert Not Sent', res.message);
      }
    } catch (err: any) {
      toast.error('Alert Failed', err.message || 'Could not send the test alert.');
    } finally {
      setIsSendingTestAlert(false);
    }
  };

  const handleSaveAlertConfig = async () => {
    setIsSavingAlertConfig(true);
    try {
      await api.tenants.updateMySettings({
        alertRecipientEmail: alertRecipientEmail.trim(),
        slackWebhookUrl: slackWebhookUrl.trim(),
        alertThresholdDays,
      });
      toast.success(
        'Alert Policy Saved',
        `First alert at ${alertThresholdDays} days before expiry, then at 14, 7, 3 and 1 days.`
      );
    } catch (err: any) {
      toast.error('Save Failed', err?.message || 'Could not persist alert preferences.');
    } finally {
      setIsSavingAlertConfig(false);
    }
  };

  const criticalCount = certs.filter(
    (c) => c.status !== CertStatus.REVOKED && ((c.daysRemaining ?? Infinity) <= 7 || c.status === CertStatus.EXPIRED)
  ).length;
  const expiringCount = certs.filter(
    (c) => c.status !== CertStatus.REVOKED && (c.daysRemaining ?? Infinity) <= 30 && (c.daysRemaining ?? Infinity) > 7
  ).length;

  const watchlist = certs.filter(
      (c) =>
c.status !== CertStatus.REVOKED &&
  ((c.daysRemaining ?? Infinity) <= 30 ||
    c.status === CertStatus.EXPIRED ||
    c.status === CertStatus.PENDING_APPROVAL ||
    c.status === CertStatus.AWAITING_CA_VERIFICATION ||
    c.status === CertStatus.RENEWAL_FAILED),
  );

const toggleSelectCert = (id: string) => {
  setSelectedCertIds((prev) =>
    prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
  );
};

const allWatchlistSelected =
  watchlist.length > 0 && watchlist.every((c) => selectedCertIds.includes(c.id));

const toggleSelectAllWatchlist = () => {
  if (allWatchlistSelected) {
    setSelectedCertIds([]);
  } else {
    setSelectedCertIds(watchlist.map((c) => c.id));
  }
};

/** Starts the renewal that fits the certificate. 'NEEDS_PERSON': someone must give a CSR or act on the origin first. */
const startRenewal = async (cert: Certificate): Promise<'RENEWED' | 'REQUESTED' | 'NEEDS_PERSON'> => {
  if (cert.renewsByRequest) {
    await api.workflow.renewNow(cert.id);
    return 'REQUESTED';
  }
  if (!cert.hasRenewalCsr || cert.trackingMode === CertificateTrackingMode.MONITORED) return 'NEEDS_PERSON';
  const updated = await api.certificates.renew(cert.id);
  onCertUpdated?.(updated);
  return updated.status === CertStatus.ACTIVE ? 'RENEWED' : 'REQUESTED';
};

const handleApproveSingle = async (cert: Certificate) => {
  setApprovingCertId(cert.id);
  try {
    const result = await startRenewal(cert);
    if (result === 'NEEDS_PERSON') {
      toast.info('One more step', `Finish the renewal of ${cert.domain} on its certificate page.`);
      onRenewCert(cert);
      return;
    }
    setSelectedCertIds((prev) => prev.filter((id) => id !== cert.id));
    if (result === 'RENEWED') toast.success('Certificate renewed', `Download the PEM Bundle for ${cert.domain} and install it on your server.`);
    else toast.success('Renewal requested', `The renewal of ${cert.domain} has started. It is not finished yet.`);
  } catch (err: any) {
    toast.error('Renewal Failed', err.message || `Could not renew ${cert.domain}. Opening certificate...`);
    onRenewCert(cert);
  } finally {
    setApprovingCertId(null);
  }
};

const handleApproveBulk = async () => {
  const targets = watchlist.filter((c) => selectedCertIds.includes(c.id));
  if (targets.length === 0) return;
  setIsApprovingBulk(true);
  const count = { RENEWED: 0, REQUESTED: 0, NEEDS_PERSON: 0, FAILED: 0 };
  for (const cert of targets) {
    try {
      count[await startRenewal(cert)]++;
    } catch {
      count.FAILED++;
    }
  }
  setSelectedCertIds([]);
  setIsApprovingBulk(false);
  const summary = [
    count.RENEWED && `${count.RENEWED} renewed, install them on your servers`,
    count.REQUESTED && `${count.REQUESTED} requested`,
    count.NEEDS_PERSON && `${count.NEEDS_PERSON} must be renewed from the certificate page`,
    count.FAILED && `${count.FAILED} failed`,
  ].filter(Boolean).join('; ');
  if (count.FAILED || count.NEEDS_PERSON) toast.warning('Bulk renewal finished', `${summary}.`);
  else toast.success('Bulk renewal finished', `${summary}.`);
};

return (
  <div className="mr-3 mb-6 space-y-6">
    {/* Header with Title and Quick Test Dispatch */}
    <div className="bg-white rounded-[28px] soft-card p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
      <div className="flex items-center gap-3.5">
        <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-amber-500 text-white flex items-center justify-center shadow-md shadow-rose-500/20">
          <Bell className="h-6 w-6" />
        </div>
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
            Alerts &amp; Security Watchdog
          </h3>
          <p className="text-xs text-slate-500">
            Automated X.509 expiration alerts, SMTP notifications, and zero-trust policy thresholds.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 self-stretch md:self-auto">
        {canManagePolicy && (
          <button
            type="button"
            onClick={handleSendTestAlert}
            disabled={isSendingTestAlert}
            className="flex-1 md:flex-initial px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSendingTestAlert ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>Send Test Alert via SMTP</span>
          </button>
        )}
      </div>
    </div>

    {/* Status Overview Stat Badges */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <div className="bg-white rounded-2xl soft-card p-4 border border-slate-100 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Critical Expiry
          </div>
          <div className="text-lg font-black text-rose-600">{criticalCount}</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl soft-card p-4 border border-slate-100 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
          <Clock className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Expiring &le;30d
          </div>
          <div className="text-lg font-black text-amber-600">{expiringCount}</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl soft-card p-4 border border-slate-100 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
          <Mail className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            SMTP Relay
          </div>
          <div className="text-xs font-black text-emerald-600 flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Gmail Active
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl soft-card p-4 border border-slate-100 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
          <Activity className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Watchdog Cycle
          </div>
          <div className="text-xs font-black text-blue-600">Every 30s Loop</div>
        </div>
      </div>
    </div>

    {/* Main Content: Left Active Feed, Right Policy Config */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Active Expiry Watchlist (7 cols) */}
      <div className="lg:col-span-7 bg-white rounded-[28px] soft-card p-6 border border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-500" />
            <h4 className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
              Pending Renewal Approvals &amp; Watchlist
            </h4>
          </div>
          <div className="flex items-center gap-2">
            {canRenew && watchlist.length > 0 && (
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allWatchlistSelected}
                  onChange={toggleSelectAllWatchlist}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Select All</span>
              </label>
            )}
            {canRenew && selectedCertIds.length > 0 && (
              <button
                type="button"
                onClick={handleApproveBulk}
                disabled={isApprovingBulk}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isApprovingBulk ? 'animate-spin' : ''}`} />
                <span>
                  {isApprovingBulk
                    ? 'Renewing...'
                    : `Approve & Renew (${selectedCertIds.length})`}
                </span>
              </button>
            )}
            <span className="text-[11px] text-slate-400 font-medium">
              &le; 30d
            </span>
          </div>
        </div>

        {watchlist.length === 0 ? (
          <div className={`py-12 text-center space-y-2 ${certs.length === 0 ? 'relative overflow-hidden xl:min-h-[400px]' : ''}`}>
            {certs.length === 0 && <CornerPreview><AlertsExample /></CornerPreview>}
            <div className="h-10 w-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h5 className="font-extrabold text-xs text-slate-800">All Production Certs Healthy</h5>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
              No certificates currently violate the 30-day warning threshold. The autonomous engine continues background monitoring.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {watchlist.map((cert) => {
              const isCritical = (cert.daysRemaining ?? Infinity) <= 7 || cert.status === CertStatus.EXPIRED;
              const isSelected = selectedCertIds.includes(cert.id);
              const isApprovingThis = approvingCertId === cert.id;
              return (
                <div
                  key={cert.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${isCritical ? 'bg-rose-50/40 border-rose-200' : 'bg-amber-50/30 border-amber-200'
                    }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {canRenew && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectCert(cert.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-xs text-slate-900 truncate">
                          {cert.domain}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${isCritical ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                            }`}
                        >
                          {(cert.daysRemaining ?? Infinity) <= 0 ? 'EXPIRED' : `${cert.daysRemaining}d Left`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono truncate">
                        {cert.issuer} &bull; Expires: {(cert.notAfter ? new Date(cert.notAfter).toLocaleDateString() : 'Not issued yet')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {canRenew && (
                      <button
                        type="button"
                        disabled={isApprovingThis || isApprovingBulk}
                        onClick={() => handleApproveSingle(cert)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${isApprovingThis ? 'animate-spin' : ''}`} />
                        <span>{isApprovingThis ? 'Renewing...' : 'Approve & Renew'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Notification Policy Configuration (5 cols) */}
      <div className="lg:col-span-5 bg-white rounded-[28px] soft-card p-6 border border-slate-100 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-600" />
            <h4 className="text-xs font-extrabold text-[#0F172A] uppercase tracking-wider">
              Notification Channels &amp; Policy
            </h4>
          </div>
          {!canManagePolicy && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200 flex items-center gap-1">
              <Lock className="h-3 w-3" />
              <span>Read-Only</span>
            </span>
          )}
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Alert Email Recipients
            </label>
            <div className="relative">
              <Mail className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={alertRecipientEmail}
                onChange={(e) => setAlertRecipientEmail(e.target.value)}
                disabled={!canManagePolicy}
                placeholder="secops@yourcompany.com, admin@yourcompany.com"
                className={`w-full pl-9 pr-3 py-2 rounded-xl border font-mono text-xs ${!canManagePolicy
                  ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                  : 'bg-slate-50 border-slate-200 focus:ring-2 focus:ring-blue-500 focus:outline-hidden'
                  }`}
              />
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              {canManagePolicy
                ? 'Up to 5 addresses, comma-separated. Empty: alerts go to the organization admins.'
                : 'Centrally configured by Tenant Administrator / Security Lead.'}
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              First Alert (days before expiry)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '7 Days', days: 7 },
                { label: '14 Days', days: 14 },
                { label: '30 Days', days: 30 },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  disabled={!canManagePolicy}
                  onClick={() => setAlertThresholdDays(opt.days)}
                  className={`py-2 px-3 rounded-xl font-bold text-xs border text-center transition-all ${!canManagePolicy ? 'cursor-not-allowed opacity-70 ' : 'cursor-pointer '
                    }${alertThresholdDays === opt.days
                      ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Slack / Microsoft Teams Webhook URL
            </label>
            <input
              type="url"
              value={slackWebhookUrl}
              onChange={(e) => setSlackWebhookUrl(e.target.value)}
              disabled={!canManagePolicy}
              placeholder="https://hooks.slack.com/services/..."
              className={`w-full px-3 py-2 rounded-xl border font-mono text-xs ${!canManagePolicy
                ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                : 'bg-slate-50 border-slate-200 focus:ring-2 focus:ring-blue-500 focus:outline-hidden'
                }`}
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Optional. Slack incoming webhook or Teams webhook; gets expiry, renewal-failure and security alerts.
            </p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[11px] text-slate-800">Autonomous Auto-Renewal</span>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-100 text-emerald-800">
                Active (30s)
              </span>
            </div>
            <p className="text-[10px] text-slate-500">
              When certificates hit &le;30 days, the platform automatically issues renewed certificates and logs audit trail events.
            </p>
          </div>

          {canManagePolicy ? (
            <button
              type="button"
              onClick={handleSaveAlertConfig}
              disabled={isSavingAlertConfig}
              className="w-full py-2.5 rounded-xl font-bold text-xs text-white bg-slate-900 hover:bg-slate-800 transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSavingAlertConfig ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>Save Notification Policy</span>
            </button>
          ) : (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500 font-medium flex items-center justify-center gap-2">
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              <span>Policy configuration is restricted to Tenant Admin / Security Lead</span>
            </div>
          )}
        </div>
      </div>
    </div>
  </div >
);
};
