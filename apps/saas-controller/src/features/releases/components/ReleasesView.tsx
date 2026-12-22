import React, { useState } from 'react';
import { Upload, Download } from 'lucide-react';
import { Modal, InfoBubble } from '@clm/ui';
import type { Release } from '../../../types';

interface ReleasesViewProps {
  releases: Release[];
<<<<<<< HEAD
  onPublishRelease: (data: {
    version: string;
    summary: string;
    channel?: 'STABLE_ENTERPRISE' | 'BETA' | 'SECURITY_CRITICAL';
    sha256?: string;
    downloadUrl?: string;
    cvePatches?: string[];
  }) => Promise<void>;
=======
  onPublishRelease: (version: string, summary: string, downloadUrl: string, sha256: string) => Promise<void>;
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
}

export const ReleasesView: React.FC<ReleasesViewProps> = ({
  releases,
  onPublishRelease,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [newVersion, setNewVersion] = useState('v1.3.0');
  const [newSummary, setNewSummary] = useState('');
<<<<<<< HEAD
  const [channel, setChannel] = useState<'STABLE_ENTERPRISE' | 'BETA' | 'SECURITY_CRITICAL'>('STABLE_ENTERPRISE');
  const [sha256, setSha256] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [cves, setCves] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handlePublish = async () => {
    if (!newVersion || !newSummary) return;
    setIsSubmitting(true);
    try {
      await onPublishRelease({
        version: newVersion,
        summary: newSummary,
        channel,
        sha256: sha256.trim() || undefined,
        downloadUrl: downloadUrl.trim() || undefined,
        cvePatches: cves.split(',').map((c) => c.trim()).filter(Boolean),
      });
      setShowModal(false);
      setNewSummary('');
      setSha256('');
      setDownloadUrl('');
      setCves('');
    } finally {
      setIsSubmitting(false);
    }
=======
  const [downloadUrl, setDownloadUrl] = useState('');
  const [sha256, setSha256] = useState('');
  const canPublish = !!newVersion && /^https:\/\//.test(downloadUrl.trim()) && /^[0-9a-fA-F]{64}$/.test(sha256.trim());

  const handlePublish = async () => {
    if (!canPublish) return;
    await onPublishRelease(newVersion, newSummary, downloadUrl, sha256);
    setShowModal(false);
    setNewSummary('');
    setDownloadUrl('');
    setSha256('');
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">Gateway Version Release Manager</h3>
            <InfoBubble
              variant="info"
              title="Gateway Version Release Manager"
              content="Publish official daemon binaries. Connected customer gateways in Tenant Portals receive automated 1-click rolling upgrade prompts. Tracks adoption rates and SHA256 verification."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="primary-gradient-btn flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Publish New Version</span>
          </button>
        </div>

        <div className="space-y-3">
          {releases.map((rel) => (
            <div key={rel.version} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-slate-900 font-mono text-sm">{rel.version}</span>
                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[10px] font-bold">
                    {rel.channel}
                  </span>
                  <span className="text-xs text-slate-400">Released: {rel.releasedAt}</span>
                </div>
                <p className="text-xs text-slate-600 max-w-2xl">{rel.summary}</p>
                <div className="text-[11px] font-mono text-slate-400 truncate max-w-xl">
                  SHA256: {rel.sha256}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-bold text-slate-900">{rel.adoptionRate}</div>
                  <div className="text-[10px] text-slate-400">Fleet Adoption</div>
                </div>
                <a
                  href={rel.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 border border-slate-200 rounded-xl hover:bg-white text-slate-600"
                  title="Download Binary Package"
                >
                  <Download className="w-4 h-4" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Publish Release Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title="Publish Gateway Daemon Version"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Publish an official runtime binary. Connected customer gateways will receive an automated rolling upgrade prompt.
          </p>
          <div>
            <label className="text-xs font-bold text-slate-700">Version Identifier</label>
            <input
              type="text"
              value={newVersion}
              onChange={(e) => setNewVersion(e.target.value)}
              placeholder="v1.3.0"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
          <div>
<<<<<<< HEAD
            <label className="text-xs font-bold text-slate-700">Release Channel</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as any)}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="STABLE_ENTERPRISE">STABLE_ENTERPRISE</option>
              <option value="BETA">BETA</option>
              <option value="SECURITY_CRITICAL">SECURITY_CRITICAL</option>
            </select>
=======
            <label className="text-xs font-bold text-slate-700">Binary download URL (https)</label>
            <input
              type="url"
              value={downloadUrl}
              onChange={(e) => setDownloadUrl(e.target.value)}
              placeholder="https://releases.example.com/substation/2.1.0/clm-substation-linux-amd64"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">SHA-256 of the binary</label>
            <input
              type="text"
              value={sha256}
              onChange={(e) => setSha256(e.target.value)}
              placeholder="64 hex characters"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
            <p className="text-[11px] text-slate-500 mt-1">Substations verify the download against this hash before upgrading.</p>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Release Changelog & Security Advisories</label>
            <textarea
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              rows={3}
              placeholder="Describe CVE patches, cloud SDK upgrades, or target deployer adapters..."
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">SHA-256 Checksum (Optional)</label>
            <input
              type="text"
              value={sha256}
              onChange={(e) => setSha256(e.target.value)}
              placeholder="Calculated automatically if left empty"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Custom Download / S3 URL (Optional)</label>
            <input
              type="text"
              value={downloadUrl}
              onChange={(e) => setDownloadUrl(e.target.value)}
              placeholder="https://cdn.clm-platform.internal/dist/gateway/..."
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">CVE Patches (Comma-separated)</label>
            <input
              type="text"
              value={cves}
              onChange={(e) => setCves(e.target.value)}
              placeholder="CVE-2026-1021, CVE-2026-4029"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handlePublish}
<<<<<<< HEAD
              disabled={isSubmitting || !newVersion || !newSummary}
=======
              disabled={!canPublish}
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
            >
              {isSubmitting ? 'Publishing...' : 'Publish Release'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
