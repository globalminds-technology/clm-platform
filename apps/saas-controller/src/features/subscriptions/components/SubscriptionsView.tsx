import React from 'react';
import { InfoBubble } from '@clm/ui';

export const SubscriptionsView: React.FC = () => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-6">
      <div className="flex items-center gap-1.5">
        <h3 className="text-base font-bold text-slate-900">Commercial Packaging & Plans</h3>
        <InfoBubble
          variant="info"
          title="Commercial Packaging & Plans"
          content="Feature gates, certificate quota limits, and pricing tiers provisioned across the CLM Platform. Four tiers from Starter PAYG to Enterprise Plus with PQC readiness."
          iconClassName="h-3.5 w-3.5 text-slate-400"
          className="shrink-0"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="border border-slate-200 rounded-2xl p-5 space-y-3 bg-slate-50/50">
          <div className="text-xs font-bold text-slate-400 uppercase">Tier 1</div>
          <div className="text-lg font-extrabold text-slate-900">Starter PAYG</div>
          <div className="text-2xl font-black text-emerald-600">$450 <span className="text-xs text-slate-400 font-normal">/ mo</span></div>
          <ul className="text-xs space-y-2 text-slate-600 pt-2 border-t border-slate-200">
            <li>• Up to 25 Active Certificates</li>
            <li>• 1 Customer Gateway</li>
            <li>• Let's Encrypt Public CA</li>
            <li>• Community Support</li>
          </ul>
        </div>

        <div className="border border-slate-200 rounded-2xl p-5 space-y-3 bg-slate-50/50">
          <div className="text-xs font-bold text-slate-400 uppercase">Tier 2</div>
          <div className="text-lg font-extrabold text-slate-900">Commercial</div>
          <div className="text-2xl font-black text-emerald-600">$1,950 <span className="text-xs text-slate-400 font-normal">/ mo</span></div>
          <ul className="text-xs space-y-2 text-slate-600 pt-2 border-t border-slate-200">
            <li>• Up to 250 Active Certificates</li>
            <li>• 3 Customer Gateways</li>
            <li>• DigiCert & Sectigo Integration</li>
            <li>• AWS CloudFormation 1-Click</li>
          </ul>
        </div>

        <div className="border-2 border-emerald-500 rounded-2xl p-5 space-y-3 bg-emerald-50/30 relative">
          <span className="absolute top-3 right-3 px-2 py-0.5 bg-emerald-600 text-white text-[10px] font-bold rounded-full">POPULAR</span>
          <div className="text-xs font-bold text-emerald-600 uppercase">Tier 3</div>
          <div className="text-lg font-extrabold text-slate-900">Enterprise Standard</div>
          <div className="text-2xl font-black text-emerald-600">$3,200 <span className="text-xs text-slate-400 font-normal">/ mo</span></div>
          <ul className="text-xs space-y-2 text-slate-600 pt-2 border-t border-emerald-200">
            <li>• Up to 1,000 Active Certificates</li>
            <li>• 10 Customer Gateways</li>
            <li>• Cloud KMS Private Key Residency</li>
            <li>• Automated Short Lifespan (45-day)</li>
          </ul>
        </div>

        <div className="border border-slate-200 rounded-2xl p-5 space-y-3 bg-slate-50/50">
          <div className="text-xs font-bold text-slate-400 uppercase">Tier 4</div>
          <div className="text-lg font-extrabold text-slate-900">Enterprise Plus</div>
          <div className="text-2xl font-black text-emerald-600">$4,800 <span className="text-xs text-slate-400 font-normal">/ mo</span></div>
          <ul className="text-xs space-y-2 text-slate-600 pt-2 border-t border-slate-200">
            <li>• Unlimited Certificates</li>
            <li>• Unlimited Gateways (Multi-Cloud)</li>
            <li>• PQC ML-KEM/ML-DSA Suite</li>
            <li>• 24/7 Dedicated SRE SLA</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
