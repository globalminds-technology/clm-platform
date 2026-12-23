import React, { useEffect, useState } from 'react';
import {
  Cloud,
  Zap,
  CheckCircle2,
  Clock,
  Loader2,
} from 'lucide-react';
import { Modal, toast } from '@clm/ui';
import { api } from '../../../config/api';
import { SsmInstallPanel } from './SsmInstallPanel';
import { type DirectCloudGatewayProvisionResponse, type StackEvent } from '@clm/shared-types';

interface EnrollGatewayModalProps {
  isOpen: boolean;
  onClose: () => void;
  enrollToken?: string;
  onDeploymentInitiated?: (gatewayId: string) => void;
}

export const EnrollGatewayModal: React.FC<EnrollGatewayModalProps> = ({
  isOpen,
  onClose,
  enrollToken: initialEnrollToken,
  onDeploymentInitiated,
}) => {
  const [enrollTab, setEnrollTab] = useState<'auto-cloud' | 'existing-ec2' | 'on-prem'>('auto-cloud');
  const [copiedToken, setCopiedToken] = useState(false);
  const [localToken, setLocalToken] = useState(initialEnrollToken || '');
  const [generatedGatewayId, setGeneratedGatewayId] = useState<string | null>(null);
  const [installCommand, setInstallCommand] = useState('');
  const [windowsCommand, setWindowsCommand] = useState('');
  const [environment, setEnvironment] = useState('PROD');
  const [siteLabel, setSiteLabel] = useState('');
  // Which main gateway serves the new substation ('' = the shared one). Only active ones are offered.
  const [mainGatewayId, setMainGatewayId] = useState('');
  const [mainGateways, setMainGateways] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (!isOpen) return;
    api.http.raw('main-gateways').then(async (res) => {
      if (!res.ok) return;
      const d = await res.json();
      setMainGateways(
        (d.mainGateways || [])
          .filter((m: any) => m.status === 'ACTIVE')
          .map((m: any) => ({ id: m.id, label: `${m.name} · ${m.regionName || m.region}` })),
      );
    }).catch(() => undefined);
  }, [isOpen]);
  const [isGeneratingToken, setIsGeneratingToken] = useState(false);

  // Auto Cloud Provisioning Form State (Clean defaults with helpful placeholders)
  const [gatewayName, setGatewayName] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [awsAccountId, setAwsAccountId] = useState('');
  const [awsRoleArn, setAwsRoleArn] = useState('');
  const [vpcId, setVpcId] = useState('');
  const [subnetId, setSubnetId] = useState('');
  const [instanceType, setInstanceType] = useState('t3.micro');

  // Deployment In-Progress State
  const [isDeploying, setIsDeploying] = useState(false);
  const [deploymentResult, setDeploymentResult] = useState<DirectCloudGatewayProvisionResponse | null>(null);
  const [stackEvents, setStackEvents] = useState<StackEvent[]>([]);
  const [stackStatus, setStackStatus] = useState<'CREATE_IN_PROGRESS' | 'CREATE_COMPLETE' | 'ROLLBACK_IN_PROGRESS' | 'FAILED'>('CREATE_IN_PROGRESS');
  const [isStackComplete, setIsStackComplete] = useState(false);

  // Lazy token generator for On-Premises tab only when requested
  const handleGenerateOnPremToken = async () => {
    if (localToken) return;
    setIsGeneratingToken(true);
    try {
      const res = await api.gateways.enroll({
        name: gatewayName.trim() || `substation-${crypto.randomUUID().slice(0, 6)}`,
        targetTypesSupported: ['NGINX' as any, 'APACHE' as any],
        environment: environment as any,
        locationType: (enrollTab === 'existing-ec2' ? 'AWS' : 'ON_PREM') as any,
        region: enrollTab === 'existing-ec2' ? region : undefined,
        siteLabel: siteLabel.trim() || undefined,
        mainGatewayId: mainGatewayId || undefined,
      });
      setLocalToken(res.token);
      setInstallCommand(res.installCommand);
      setWindowsCommand(res.installCommandWindows || '');
      setGeneratedGatewayId(res.gatewayId);
      toast.success('Enrollment Token Generated', 'Ready for installation.');
    } catch (err: any) {
      toast.error('Token Generation Failed', err.message || 'Could not generate token');
    } finally {
      setIsGeneratingToken(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedToken(true);
    toast.info('Command Copied', 'Installation command copied to clipboard.');
    setTimeout(() => setCopiedToken(false), 2000);
  };

  // The server builds the install command (hub URL + pinned hub CA); add where the binary comes from.
  const hubUrl = installCommand.match(/--hub (\S+)/)?.[1] ?? '';
  // The server already adds --download-base when SUBSTATION_DOWNLOAD_BASE is set. Never show a placeholder.
  const shellCommand = installCommand;
  const missingDownload = !!installCommand && !installCommand.includes('--download-base');
  const userDataScript = shellCommand ? `#!/bin/bash\nset -e\n${shellCommand.replace('| sudo bash', '| bash')}` : '';
  const dockerCommand = `docker run -d --restart=always --name clm-substation \\
  -e CLM_HUB_URL="${hubUrl}" \\
  -e CLM_ENROLL_TOKEN="${localToken}" \\
  -v clm-substation:/var/lib/clm-substation \\
  clm-substation:2.0.0`;

  const extractAwsResourceId = (value: string, prefix: 'vpc-' | 'subnet-'): string => {
    const trimmed = value.trim();
    const match = trimmed.match(new RegExp(`(${prefix}[a-zA-Z0-9]+)`));
    return match?.[1] ?? trimmed;
  };

  const handleStartCloudProvisioning = async () => {
    const cleanAccountId = awsAccountId.trim();
    const cleanRoleArn = awsRoleArn.trim();
    const cleanVpcId = extractAwsResourceId(vpcId, 'vpc-');
    const cleanSubnetId = extractAwsResourceId(subnetId, 'subnet-');

    const missing: string[] = [];
    if (!cleanAccountId) missing.push('AWS Account ID');
    if (!cleanRoleArn) missing.push('IAM Role ARN');
    if (!cleanVpcId) missing.push('VPC ID');
    if (!cleanSubnetId) missing.push('Subnet ID');

    if (missing.length > 0) {
      toast.error('Missing Required Parameters', `Please fill in: ${missing.join(', ')}.`);
      return;
    }

    if (!cleanRoleArn.startsWith('arn:aws:iam::') || !cleanRoleArn.includes(':role/')) {
      toast.error(
        'Invalid IAM Role ARN',
        'IAM Cross-Account Role ARN must look like arn:aws:iam::123456789012:role/RoleName.',
      );
      return;
    }

    if (!cleanVpcId.startsWith('vpc-')) {
      toast.error('Invalid VPC ID', 'Customer VPC ID must start with vpc-...');
      return;
    }

    if (!cleanSubnetId.startsWith('subnet-')) {
      toast.error('Invalid Subnet ID', 'Subnet ID must start with subnet-...');
      return;
    }

    setIsDeploying(true);
    try {
      const res = await api.gateways.provisionCloud({
        gatewayName: gatewayName.trim() || 'aws-vpc-gateway-01',
        region,
        awsAccountId: cleanAccountId,
        awsRoleArn: cleanRoleArn,
        vpcId: cleanVpcId,
        subnetId: cleanSubnetId,
        instanceType,
      });

      toast.success('Deployment Initiated', `Creating CloudFormation stack ${res.stackName}. Tracking live progress...`);
      setIsDeploying(false);

      if (onDeploymentInitiated) {
        onDeploymentInitiated(res.gatewayId);
      } else {
        setDeploymentResult(res);
        pollStackStatus(res.gatewayId);
      }
    } catch (err: any) {
      toast.error('Provisioning Failed', err.message || 'Could not initiate CloudFormation stack.');
      setIsDeploying(false);
    }
  };

  const pollStackStatus = async (gatewayId: string) => {
    try {
      const statusRes = await api.gateways.getStackStatus(gatewayId);
      setStackEvents(statusRes.events || []);
      setStackStatus(statusRes.status);

      if (statusRes.heartbeatReceived) {
        setIsStackComplete(true);
        setIsDeploying(false);
        toast.success('Gateway Activated!', 'EC2 satellite daemon successfully heartbeated and is now ONLINE.');
      } else if (statusRes.status === 'FAILED') {
        setIsDeploying(false);
        toast.error('CloudFormation Stack Failed', 'Stack creation failed or rolled back in AWS. Check event logs below.');
      } else {
        // Poll AWS CloudFormation & heartbeat status every 4 seconds
        setTimeout(() => pollStackStatus(gatewayId), 4000);
      }
    } catch {
      setIsDeploying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Deploy Zero-Trust Satellite Gateway Daemon"
      description="Private keys never leave the customer network. Deploys an automated edge daemon in your VPC or datacenter."
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#F8FAFC] border border-slate-100">
          <button
            type="button"
            onClick={() => setEnrollTab('auto-cloud')}
            className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              enrollTab === 'auto-cloud'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            🚀 AWS VPC Auto-Deploy
          </button>
          <button
            type="button"
            onClick={() => setEnrollTab('existing-ec2')}
            className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              enrollTab === 'existing-ec2'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            ☁️ Existing AWS EC2
          </button>
          <button
            type="button"
            onClick={() => setEnrollTab('on-prem')}
            className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              enrollTab === 'on-prem'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
            }`}
          >
            🏢 On-Premises / Docker
          </button>
        </div>

            {/* Tab 1: Automated In-Console Direct Cloud Deployment */}
            {enrollTab === 'auto-cloud' && (
              <div className="space-y-4">
                {!deploymentResult ? (
                  <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-500/10 via-indigo-500/5 to-transparent border border-blue-500/20 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Cloud className="h-5 w-5 text-blue-600" />
                        <h4 className="text-xs font-extrabold text-slate-900">
                          Automated In-Console Cloud Provisioning (Zero-Trust)
                        </h4>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white shadow-sm">
                        Recommended (No Manual YAML)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      CLM Backend communicates with your AWS Account using cross-account IAM role delegation to execute a CloudFormation stack. The Satellite Gateway daemon boots up inside your private VPC with outbound-only communication (Port 443).
                    </p>

                          {/* Form Fields */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Gateway Name</label>
                              <input
                                type="text"
                                value={gatewayName}
                                onChange={(e) => setGatewayName(e.target.value)}
                                placeholder="e.g. prod-vpc-gateway-01"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">AWS Target Region</label>
                              <select
                                value={region}
                                onChange={(e) => setRegion(e.target.value)}
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                              >
                                <option value="us-east-1">us-east-1 (N. Virginia)</option>
                                <option value="us-west-2">us-west-2 (Oregon)</option>
                                <option value="eu-west-1">eu-west-1 (Ireland)</option>
                                <option value="eu-central-1">eu-central-1 (Frankfurt)</option>
                                <option value="ap-southeast-1">ap-southeast-1 (Singapore)</option>
                                <option value="ap-south-1">ap-south-1 (Mumbai)</option>
                              </select>
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Customer AWS Account ID</label>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={12}
                                pattern="[0-9]{12}"
                                value={awsAccountId}
                                onChange={(e) => setAwsAccountId(e.target.value.replace(/\D/g, '').slice(0, 12))}
                                placeholder="e.g. 123456789012"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">IAM Cross-Account Role ARN</label>
                              <input
                                type="text"
                                value={awsRoleArn}
                                onChange={(e) => setAwsRoleArn(e.target.value)}
                                placeholder="arn:aws:iam::123456789012:role/CLM-CrossAccount-Provisioner"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Customer VPC ID</label>
                              <input
                                type="text"
                                value={vpcId}
                                onChange={(e) => setVpcId(extractAwsResourceId(e.target.value, 'vpc-'))}
                                placeholder="vpc-0123456789abcdef0"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Subnet ID (Public or Private w/ NAT)</label>
                              <input
                                type="text"
                                value={subnetId}
                                onChange={(e) => setSubnetId(extractAwsResourceId(e.target.value, 'subnet-'))}
                                placeholder="subnet-0123456789abcdef0"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">EC2 Instance Type</label>
                              <select
                                value={instanceType}
                                onChange={(e) => setInstanceType(e.target.value)}
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                              >
                                <option value="t3.micro">t3.micro (2 vCPU, 1 GiB RAM — Free Tier • Recommended)</option>
                                <option value="t3.small">t3.small (2 vCPU, 2 GiB RAM)</option>
                                <option value="t3.medium">t3.medium (2 vCPU, 4 GiB RAM)</option>
                                <option value="t3.large">t3.large (2 vCPU, 8 GiB RAM)</option>
                                <option value="c6i.large">c6i.large (Compute Optimized)</option>
                              </select>
                            </div>
                          </div>

                            <div className="pt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={handleStartCloudProvisioning}
                                disabled={isDeploying}
                                className="primary-gradient-btn px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50"
                              >
                                {isDeploying ? <Loader2 className="h-4 w-4 animate-spin text-white" /> : <Zap className="h-4 w-4 text-amber-300" />}
                                <span className="text-white">Deploy Gateway Directly into VPC</span>
                              </button>
                            </div>
                          </div>
                          ) : (
                          /* Live Deployment Progress & Event Timeline */
                          <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                              <div>
                                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                  <span>Stack: {deploymentResult.stackName}</span>
                                  {isStackComplete ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                      CREATE_COMPLETE &bull; ONLINE
                                    </span>
                                  ) : stackStatus === 'CREATE_COMPLETE' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                      <CheckCircle2 className="h-3 w-3" />
                                      CREATE_COMPLETE &bull; BOOTING
                                    </span>
                                  ) : stackStatus === 'FAILED' || stackStatus === 'ROLLBACK_IN_PROGRESS' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                      {stackStatus}
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      CREATE_IN_PROGRESS
                                    </span>
                                  )}
                                </h4>
                                <p className="text-[11px] text-slate-400 font-mono mt-0.5 truncate max-w-lg">
                                  {deploymentResult.stackId}
                                </p>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] text-slate-400">Target Region:</span>
                                <div className="text-xs font-bold text-slate-800">{region}</div>
                              </div>
                            </div>

                                {/* Stepper Progress */}
                                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                                    <div className="flex justify-center mb-1 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></div>
                                    <div className="font-extrabold text-[11px] text-emerald-900">1. IAM Assumed</div>
                                  </div>
                                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                                    <div className="flex justify-center mb-1 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></div>
                                    <div className="font-extrabold text-[11px] text-emerald-900">2. Security Group</div>
                                  </div>
                                  <div className={`p-2.5 rounded-xl border ${isStackComplete || stackStatus === 'CREATE_COMPLETE' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-blue-50 border-blue-200 text-blue-900'}`}>
                                    <div className="flex justify-center mb-1">
                                      {isStackComplete || stackStatus === 'CREATE_COMPLETE' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
                                    </div>
                                    <div className="font-extrabold text-[11px]">3. EC2 Instance</div>
                                  </div>
                                  <div className={`p-2.5 rounded-xl border ${isStackComplete ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : stackStatus === 'CREATE_COMPLETE' ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                    <div className="flex justify-center mb-1">
                                      {isStackComplete ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : stackStatus === 'CREATE_COMPLETE' ? <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> : <Clock className="h-4 w-4" />}
                                    </div>
                                    <div className="font-extrabold text-[11px]">4. Beacon Online</div>
                                  </div>
                                </div>

                                  {/* Event Log Table */}
                                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                                    <div className="p-2.5 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                                      CloudFormation Stack Events
                                    </div>
                                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-[11px] font-mono">
                                      {stackEvents.map((evt, idx) => (
                                        <div key={idx} className="p-2 flex items-center justify-between">
                                          <div className="flex items-center gap-2">
                                            <span className="text-slate-400">{evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : 'now'}</span>
                                            <span className="font-bold text-slate-800">{evt.resource}</span>
                                            <span className="text-slate-500 font-sans">{evt.reason}</span>
                                          </div>
                                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${evt.status === 'CREATE_COMPLETE' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                                            }`}>
                                            {evt.status}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Live AWS Stack & Heartbeat Status Footer */}
                                  <div className="flex justify-between items-center pt-2">
                                    {isStackComplete ? (
                                      <div className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                                        <CheckCircle2 className="h-4 w-4" />
                                        <span>Zero-Trust Gateway Online &amp; Ready for Deployment!</span>
                                      </div>
                                    ) : stackStatus === 'FAILED' || stackStatus === 'ROLLBACK_IN_PROGRESS' ? (
                                      <div className="text-xs font-bold text-rose-700 flex items-center gap-1.5">
                                        <span>AWS Stack {stackStatus} — inspect event reasons above.</span>
                                      </div>
                                    ) : (
                                      <div className="text-xs font-semibold text-blue-700 flex items-center gap-2">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        <span>
                                          {stackStatus === 'CREATE_COMPLETE'
                                            ? 'EC2 launched — waiting for satellite daemon heartbeat...'
                                            : 'Provisioning CloudFormation stack in AWS...'}
                                        </span>
                                      </div>
                                    )}

                                    <button
                                      type="button"
                                      onClick={onClose}
                                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </div>
            )}
                            </div>
        )}

        {/* Tab 2: Existing AWS EC2 (Client-Managed Infrastructure) */}
        {enrollTab === 'existing-ec2' && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-4">
              <div>
                <h4 className="text-xs font-bold text-slate-800">
                  Client-Managed AWS EC2 Installation (No Cross-Account Role Needed)
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Already created your own EC2, Security Group, and IAM Instance Role? Generate a bootstrap script to install the Satellite Gateway directly onto your EC2.
                </p>
              </div>

              <SsmInstallPanel onInstalled={onDeploymentInitiated} />
              <div className="text-[11px] font-bold text-slate-500 text-center">or install by hand</div>

              {!localToken ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700">Gateway Name (Optional)</label>
                    <input
                      type="text"
                      value={gatewayName}
                      onChange={(e) => setGatewayName(e.target.value)}
                      placeholder="e.g. aws-existing-ec2-01"
                      className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200/60 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-800">Generate EC2 Bootstrap Script</div>
                      <div className="text-[11px] text-slate-500">
                        Creates a 24-hour single-use token for your EC2 User Data or SSM Session.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleGenerateOnPremToken}
                      disabled={isGeneratingToken}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isGeneratingToken ? 'Generating...' : 'Generate Script'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {missingDownload && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800" data-testid="missing-download-base">
                      The platform has no substation download address set, so this command cannot fetch the program. Ask your CertFlow administrator to set SUBSTATION_DOWNLOAD_BASE, or copy the substation file to the server and add <span className="font-mono">--binary &lt;path&gt;</span> to the command.
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] font-bold text-slate-700 mb-1">
                      Option A: Run via AWS EC2 SSH / SSM Session Manager
                    </div>
                    <div className="relative group">
                      <div className="p-3.5 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px] overflow-x-auto">
                        <pre className="whitespace-pre-wrap break-all">
                          {shellCommand}
                        </pre>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(shellCommand)
                        }
                        className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        {copiedToken ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200">
                    <div className="text-[11px] font-bold text-slate-700 mb-1">
                      Option B: Paste into EC2 Launch Template → Advanced → User Data
                    </div>
                    <div className="relative group">
                      <div className="p-3.5 rounded-xl bg-slate-900 text-blue-300 font-mono text-[11px] overflow-x-auto">
                        <pre className="whitespace-pre-wrap break-all">
                          {userDataScript}
                        </pre>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(userDataScript)
                        }
                        className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        {copiedToken ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  {generatedGatewayId && onDeploymentInitiated && (
                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onDeploymentInitiated(generatedGatewayId)}
                        className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer"
                      >
                        <Zap className="h-3.5 w-3.5 text-amber-300" />
                        <span className="text-white">Track Connection &rarr;</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: On-Premises / VM / Docker Deployment */}
        {enrollTab === 'on-prem' && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-4">
              <div>
                <h4 className="text-xs font-bold text-slate-800">1-Line Automated Linux VM Installation</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Run this on a Linux server with systemd. The substation only makes outbound HTTPS calls to the hub; private keys are generated on the host and never leave it.
                </p>
              </div>

              {!localToken && (
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] font-bold text-slate-700">Name
                    <input value={gatewayName} onChange={(e) => setGatewayName(e.target.value)} placeholder="dc1-substation-01" className="input-sm mt-1 font-mono" />
                  </label>
                  <label className="text-[11px] font-bold text-slate-700">Environment
                    <select value={environment} onChange={(e) => setEnvironment(e.target.value)} className="input-sm mt-1">
                      {['PROD', 'DR', 'UAT', 'DEV'].map((v) => <option key={v}>{v}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] font-bold text-slate-700">Site / data centre
                    <input value={siteLabel} onChange={(e) => setSiteLabel(e.target.value)} placeholder="NTT DC1" className="input-sm mt-1" />
                  </label>
                  {mainGateways.length > 0 && (
                    <label className="text-[11px] font-bold text-slate-700 col-span-3">Main gateway
                      <select value={mainGatewayId} onChange={(e) => setMainGatewayId(e.target.value)} className="input-sm mt-1">
                        <option value="">Shared main gateway</option>
                        {mainGateways.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )}
              {!localToken ? (
                <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200/60 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-slate-800">Ready to install on local VM / Datacenter?</div>
                    <div className="text-[11px] text-slate-500">Generate a unique 24-hour bootstrap token for this gateway.</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateOnPremToken}
                    disabled={isGeneratingToken}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isGeneratingToken ? 'Generating...' : 'Generate Install Command'}
                  </button>
                </div>
              ) : (
                <>
                  {missingDownload && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                      The platform has no substation download address set, so this command cannot fetch the program. Ask your CertFlow administrator to set SUBSTATION_DOWNLOAD_BASE, or copy the substation file to the server and add <span className="font-mono">--binary &lt;path&gt;</span> to the command.
                    </div>
                  )}
                  <div className="relative group">
                    <div className="p-3.5 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px] overflow-x-auto">
                      <pre className="whitespace-pre-wrap break-all">
                        {shellCommand}
                      </pre>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(shellCommand)
                      }
                      className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold shadow-sm transition-colors cursor-pointer"
                    >
                      {copiedToken ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  {windowsCommand && (
                    <div className="pt-2 border-t border-slate-200">
                      <h4 className="text-xs font-bold text-slate-800 mb-1">Windows Server (IIS, SQL Server): run in an elevated PowerShell</h4>
                      <div className="relative group">
                        <div className="p-3.5 rounded-xl bg-slate-900 text-sky-300 font-mono text-[11px] overflow-x-auto">
                          <pre className="whitespace-pre-wrap break-all">{`${windowsCommand} -DownloadBase <substation release URL>`}</pre>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(`${windowsCommand} -DownloadBase <substation release URL>`)}
                          className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold shadow-sm transition-colors cursor-pointer"
                        >
                          {copiedToken ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">Installs the CertFlowSubstation Windows service. Keys stay on the server, sealed with a DPAPI machine key.</p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200">
                    <h4 className="text-xs font-bold text-slate-800 mb-1">Docker alternative (Go substation image)</h4>
                    <div className="relative group">
                      <div className="p-3.5 rounded-xl bg-slate-900 text-blue-300 font-mono text-[11px] overflow-x-auto">
                        <pre className="whitespace-pre-wrap break-all">
                          {dockerCommand}
                        </pre>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(dockerCommand)
                        }
                        className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        {copiedToken ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          {localToken && generatedGatewayId && onDeploymentInitiated && enrollTab === 'on-prem' ? (
            <button
              type="button"
              onClick={() => onDeploymentInitiated(generatedGatewayId)}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              <span className="text-white">Track Connection &rarr;</span>
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
