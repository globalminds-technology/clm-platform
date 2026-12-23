import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { toast } from '@clm/ui';
import { api } from '../../../config/api';

const REGIONS = ['us-east-1', 'us-west-2', 'eu-west-1', 'eu-central-1', 'ap-southeast-1', 'ap-south-1'];
const input = 'w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500';

/**
 * Installs the substation on an existing EC2 instance through AWS Systems Manager: no terminal.
 * CertFlow assumes the customer's IAM role (External ID = tenant id) and sends one command.
 */
export const SsmInstallPanel: React.FC<{ onInstalled?: (gatewayId: string) => void }> = ({ onInstalled }) => {
  const [setup, setSetup] = useState<{ principalArn: string | null; externalId: string } | null>(null);
  const [name, setName] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [instanceId, setInstanceId] = useState('');
  const [roleArn, setRoleArn] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<{ commandId: string; status: string; done: boolean; ok: boolean; output: string } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api.gateways.ssmSetup().then(setSetup).catch(() => undefined);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const trust = JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: [{
        Effect: 'Allow',
        Principal: { AWS: setup?.principalArn || '<CertFlow AWS identity: ask your CertFlow administrator>' },
        Action: 'sts:AssumeRole',
        Condition: { StringEquals: { 'sts:ExternalId': setup?.externalId || '<your External ID>' } },
      }],
    },
    null,
    2,
  );
  const permissions = JSON.stringify(
    {
      Version: '2012-10-17',
      Statement: [
        { Effect: 'Allow', Action: 'ssm:SendCommand', Resource: [`arn:aws:ec2:${region}:*:instance/${instanceId || 'i-xxxxxxxx'}`, `arn:aws:ssm:${region}::document/AWS-RunShellScript`] },
        { Effect: 'Allow', Action: ['ssm:GetCommandInvocation', 'ssm:DescribeInstanceInformation'], Resource: '*' },
      ],
    },
    null,
    2,
  );

  const start = async () => {
    setBusy(true);
    setRun(null);
    try {
      const res = await api.gateways.installViaSsm({ name: name.trim() || `ec2-${instanceId.trim()}`, region, instanceId: instanceId.trim(), awsRoleArn: roleArn.trim() });
      const base = { region, instanceId: res.instanceId, awsRoleArn: roleArn.trim(), commandId: res.commandId };
      setRun({ commandId: res.commandId, status: 'Pending', done: false, ok: false, output: '' });
      toast.success('Install started', 'CertFlow sent the install command to your server through AWS Systems Manager.');
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(async () => {
        try {
          const s = await api.gateways.ssmStatus(base);
          setRun({ commandId: res.commandId, ...s });
          if (s.done) {
            if (timer.current) clearInterval(timer.current);
            if (s.ok) onInstalled?.(res.gatewayId);
          }
        } catch (e: any) {
          if (timer.current) clearInterval(timer.current);
          toast.error('Could not read the install result', e?.message || 'Try again.');
        }
      }, 4000);
    } catch (e: any) {
      toast.error('Could not start the install', e?.message || 'Check the details and try again.');
    } finally {
      setBusy(false);
    }
  };

  const ready = instanceId.trim() && roleArn.trim() && !busy;
  return (
    <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3" data-testid="ssm-install">
      <div>
        <div className="text-xs font-extrabold text-slate-900">Install automatically (no terminal)</div>
        <p className="text-[11px] text-slate-600 mt-0.5">
          CertFlow uses AWS Systems Manager to run the installer on your server. You give it a narrow IAM role once. The server needs the SSM agent (Amazon Linux has it) and an instance role with the <span className="font-mono">AmazonSSMManagedInstanceCore</span> policy.
        </p>
      </div>

      <details className="text-[11px] text-slate-700">
        <summary className="cursor-pointer font-bold">1. Create the IAM role (once)</summary>
        <div className="mt-2 space-y-2">
          <p>In AWS IAM, create a role with this <b>trust policy</b>, then attach this <b>permissions policy</b>. Your External ID is your organization&apos;s ID: it stops anyone else from using your role.</p>
          <pre className="p-2 rounded-lg bg-slate-900 text-emerald-300 overflow-x-auto text-[10px]">{trust}</pre>
          <pre className="p-2 rounded-lg bg-slate-900 text-blue-300 overflow-x-auto text-[10px]">{permissions}</pre>
        </div>
      </details>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[11px] font-bold text-slate-700">Substation name</label>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. prod-web-01" />
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-700">Region</label>
          <select className={input} value={region} onChange={(e) => setRegion(e.target.value)}>
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-700">EC2 instance ID</label>
          <input className={input} value={instanceId} onChange={(e) => setInstanceId(e.target.value)} placeholder="i-0123456789abcdef0" />
        </div>
        <div>
          <label className="text-[11px] font-bold text-slate-700">IAM role ARN</label>
          <input className={input} value={roleArn} onChange={(e) => setRoleArn(e.target.value)} placeholder="arn:aws:iam::123456789012:role/CertFlow-SsmInstall" />
        </div>
      </div>

      <button type="button" disabled={!ready} onClick={start}
        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Install on this server
      </button>

      {run && (
        <div className="space-y-1.5" data-testid="ssm-run">
          <div className="flex items-center gap-2 text-xs font-bold">
            {!run.done ? <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> : run.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-rose-600" />}
            <span>{!run.done ? 'Installing… (this takes about a minute)' : run.ok ? 'Installed. The substation will appear under Substations shortly.' : `Install ${run.status.toLowerCase()}`}</span>
          </div>
          {run.output && <pre className="p-2 rounded-lg bg-slate-900 text-slate-200 text-[10px] overflow-x-auto whitespace-pre-wrap">{run.output}</pre>}
        </div>
      )}
    </div>
  );
};
