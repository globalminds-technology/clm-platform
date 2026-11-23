import React, { useState } from 'react';
import {
  Cloud,
  Download,
  Zap,
  CheckCircle2,
  Clock,
  Loader2,
} from 'lucide-react';
import { Modal, toast } from '@clm/ui';
import { api, API_BASE_URL } from '../../../config/api';
import { type DirectCloudGatewayProvisionResponse, type StackEvent } from '@clm/shared-types';

interface EnrollGatewayModalProps {
  isOpen: boolean;
  onClose: () => void;
  enrollToken: string;
  onSimulateHandshake?: () => Promise<void>;
  isSimulatingHandshake?: boolean;
}

export const EnrollGatewayModal: React.FC<EnrollGatewayModalProps> = ({
  isOpen,
  onClose,
  enrollToken,
  onSimulateHandshake,
  isSimulatingHandshake,
}) => {
  const [enrollTab, setEnrollTab] = useState<'auto-cloud' | 'cloudformation' | 'userdata' | 'docker'>('auto-cloud');
  const [copiedToken, setCopiedToken] = useState(false);

  // Auto Cloud Provisioning Form State
  const [gatewayName, setGatewayName] = useState('prod-vpc-gateway-01');
  const [region, setRegion] = useState('us-east-1');
  const [awsAccountId, setAwsAccountId] = useState('984123847120');
  const [awsRoleArn, setAwsRoleArn] = useState('arn:aws:iam::984123847120:role/CLM-CrossAccount-Provisioner');
  const [vpcId, setVpcId] = useState('vpc-0a82b9914c1d');
  const [subnetId, setSubnetId] = useState('subnet-0129bc7882af');
  const [instanceType, setInstanceType] = useState('t3.medium');

  // Deployment In-Progress State
  const [isDeploying, setIsDeploying] = useState(false);
  const [deploymentResult, setDeploymentResult] = useState<DirectCloudGatewayProvisionResponse | null>(null);
  const [stackEvents, setStackEvents] = useState<StackEvent[]>([]);
  const [isStackComplete, setIsStackComplete] = useState(false);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedToken(true);
    toast.info('Command Copied', 'Installation command copied to clipboard.');
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const handleStartCloudProvisioning = async () => {
    if (!awsAccountId || !awsRoleArn || !vpcId || !subnetId) {
      toast.error('Missing Required Parameters', 'Please provide AWS Account, Role ARN, VPC ID, and Subnet ID.');
      return;
    }

    setIsDeploying(true);
    try {
      const res = await api.gateways.provisionCloud({
        gatewayName,
        region,
        awsAccountId,
        awsRoleArn,
        vpcId,
        subnetId,
        instanceType,
      });

      setDeploymentResult(res);
      toast.success('Direct Cloud Stack Initiated', `Creating CloudFormation stack ${res.stackName} in ${vpcId}`);

      // Poll stack events
      pollStackStatus(res.gatewayId);
    } catch (err: any) {
      toast.error('Provisioning Failed', err.message || 'Could not initiate CloudFormation stack.');
      setIsDeploying(false);
    }
  };

  const pollStackStatus = async (gatewayId: string) => {
    try {
      const statusRes = await api.gateways.getStackStatus(gatewayId);
      setStackEvents(statusRes.events || []);

      if (statusRes.status === 'CREATE_COMPLETE' || statusRes.heartbeatReceived) {
        setIsStackComplete(true);
        setIsDeploying(false);
        toast.success('Gateway Activated!', 'Satellite daemon successfully heartbeated and is now ONLINE.');
      } else {
        // Poll again in 3 seconds
        setTimeout(() => pollStackStatus(gatewayId), 3000);
      }
    } catch {
      setIsDeploying(false);
    }
  };

  const handleTriggerFirstBeacon = async () => {
    if (onSimulateHandshake) {
      await onSimulateHandshake();
      setIsStackComplete(true);
      toast.success('First Beacon Received', 'Satellite daemon handshake completed. Gateway status updated to ONLINE.');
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
            className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${enrollTab === 'auto-cloud' ? 'pill-tab-active bg-blue-600 text-white shadow-sm' : 'pill-tab-inactive'
              }`}
          >
            🚀 Auto-Deploy to VPC (In-Console)
          </button>
          <button
            type="button"
            onClick={() => setEnrollTab('cloudformation')}
            className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${enrollTab === 'cloudformation' ? 'pill-tab-active' : 'pill-tab-inactive'
              }`}
          >
            ☁️ Manual AWS Stack
          </button>
          <button
            type="button"
            onClick={() => setEnrollTab('userdata')}
            className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${enrollTab === 'userdata' ? 'pill-tab-active' : 'pill-tab-inactive'
              }`}
          >
            ⚡ EC2 User Data
          </button>
          <button
            type="button"
            onClick={() => setEnrollTab('docker')}
            className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${enrollTab === 'docker' ? 'pill-tab-active' : 'pill-tab-inactive'
              }`}
          >
            🐳 Docker / ECS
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
                              </select>
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Customer AWS Account ID</label>
                              <input
                                type="text"
                                value={awsAccountId}
                                onChange={(e) => setAwsAccountId(e.target.value)}
                                placeholder="12-digit AWS Account"
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">IAM Cross-Account Role ARN</label>
                              <input
                                type="text"
                                value={awsRoleArn}
                                onChange={(e) => setAwsRoleArn(e.target.value)}
                                placeholder="arn:aws:iam::...:role/..."
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Customer VPC ID</label>
                              <input
                                type="text"
                                value={vpcId}
                                onChange={(e) => setVpcId(e.target.value)}
                                placeholder="vpc-..."
                                className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700">Private Subnet ID</label>
                              <input
                                type="text"
                                value={subnetId}
                                onChange={(e) => setSubnetId(e.target.value)}
                                placeholder="subnet-..."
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
                                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50"
                              >
                                {isDeploying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4 text-amber-300" />}
                                <span>Deploy Gateway Directly into VPC</span>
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
                                  <div className={`p-2.5 rounded-xl border ${isStackComplete ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-blue-50 border-blue-200 text-blue-900'}`}>
                                    <div className="flex justify-center mb-1">
                                      {isStackComplete ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
                                    </div>
                                    <div className="font-extrabold text-[11px]">3. EC2 Instance</div>
                                  </div>
                                  <div className={`p-2.5 rounded-xl border ${isStackComplete ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                                    <div className="flex justify-center mb-1">
                                      {isStackComplete ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Clock className="h-4 w-4" />}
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

                                  {/* Handshake Simulator / Final Action */}
                                  <div className="flex justify-between items-center pt-2">
                                    {!isStackComplete ? (
                                      <button
                                        type="button"
                                        onClick={handleTriggerFirstBeacon}
                                        disabled={isSimulatingHandshake}
                                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                                      >
                                        {isSimulatingHandshake ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 text-amber-600" />}
                                        <span>Simulate Initial Heartbeat Beacon Handshake</span>
                                      </button>
                                    ) : (
                                      <div className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                                        <CheckCircle2 className="h-4 w-4" />
                                        <span>Zero-Trust Gateway Online & Ready for Deployment!</span>
                                      </div>
                                    )}

                                    <button
                                      type="button"
                                      onClick={onClose}
                                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </div>
            )}
                            </div>
        )}

                              {/* Tab 2: Manual CloudFormation Stack Download */}
                              {enrollTab === 'cloudformation' && (
                                <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-4">
                                  <h4 className="text-xs font-bold text-slate-800">Manual AWS CloudFormation Template</h4>
                                  <p className="text-xs text-slate-600">
                                    Download the CloudFormation template YAML if your organization requires approval through an internal CI/CD or Terraform pipeline.
                                  </p>
                                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
                                    <div className="text-[11px] font-bold text-slate-700">Bootstrap Token:</div>
                                    <div className="flex items-center justify-between p-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px]">
                                      <span className="truncate pr-2">{enrollToken}</span>
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(enrollToken)}
                                        className="px-2.5 py-1 rounded bg-slate-800 text-white text-[10px] font-bold"
                                      >
                                        {copiedToken ? 'Copied' : 'Copy'}
                                      </button>
                                    </div>
                                  </div>
                                  <a
                                    href={`${API_BASE_URL}/ingress/gateway/cloudformation.yaml`}
                                    download="clm-satellite-gateway.yaml"
                                    className="py-2 px-3 rounded-xl text-xs font-bold bg-white border border-slate-300 hover:bg-slate-50 inline-flex items-center gap-2"
                                  >
                                    <Download className="h-4 w-4 text-blue-600" />
                                    <span>Download Template (.yaml)</span>
                                  </a>
                                </div>
                              )}

                              {/* Tab 3: User Data */}
                              {enrollTab === 'userdata' && (
                                      <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                                        <h4 className="text-xs font-bold text-slate-800">Linux EC2 User Data / Shell Script</h4>
                                        <div className="p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px]">
                                          <pre className="whitespace-pre-wrap break-all">
                                            {`#!/bin/bash
curl -sSL ${API_BASE_URL}/ingress/gateway/install.sh | bash -s -- --token ${enrollToken || 'TOKEN'} --control-plane ${API_BASE_URL}`}
                                          </pre>
                                        </div>
                                      </div>
        )}

                                      {/* Tab 4: Docker */}
                                      {enrollTab === 'docker' && (
                                              <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                                                <h4 className="text-xs font-bold text-slate-800">Docker Container</h4>
                                                <div className="p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px]">
                                                  <pre className="whitespace-pre-wrap break-all">
                                                    {`docker run -d --restart=always --name clm-satellite-gateway \\
  -e CLM_CONTROL_PLANE_URL="${API_BASE_URL}" \\
  -e CLM_ENROLLMENT_TOKEN="${enrollToken || 'TOKEN'}" \\
  node:20-alpine sh -c "wget -qO- ${API_BASE_URL}/ingress/gateway/runner.js > /runner.js && node /runner.js"`}
                                                  </pre>
                                                </div>
                                              </div>
        )}

                                              <div className="flex justify-end pt-2 border-t border-slate-100">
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
