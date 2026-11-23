import React, { useState } from 'react';
import { Layers, Sparkles, Shield } from 'lucide-react';
import { Modal } from '@clm/ui';
import type { ProductType } from '../../types';

interface ProductSwitcherProps {
  selectedProduct: ProductType;
  setSelectedProduct: (product: ProductType) => void;
}

export const ProductSwitcher: React.FC<ProductSwitcherProps> = ({
  selectedProduct,
  setSelectedProduct,
}) => {
  return (
    <div className="bg-white rounded-2xl p-2.5 mr-3 mb-6 soft-card border border-emerald-100 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider pl-2">Product Line:</span>
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSelectedProduct('clm')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              selectedProduct === 'clm'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>CLM 4.0 Core</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedProduct('pqc')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              selectedProduct === 'pqc'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-600" />
            <span>PQC Shield Suite</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedProduct('cloud-sec')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              selectedProduct === 'cloud-sec'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Shield className="w-3.5 h-3.5 text-blue-600" />
            <span>Cloud Security Compliance</span>
          </button>
        </div>
      </div>
      <div className="text-xs text-slate-500 font-medium pr-3 flex items-center gap-1">
        <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
        Stripe & AWS Marketplace Sync Active
      </div>
    </div>
  );
};

interface AddOrgModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateOrg: (name: string, slug: string, tier: string) => void;
}

export const AddOrgModal: React.FC<AddOrgModalProps> = ({ isOpen, onClose, onCreateOrg }) => {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [tier, setTier] = useState('ENTERPRISE');

  const handleCreate = () => {
    if (!name) return;
    onCreateOrg(name, slug, tier);
    onClose();
    setName('');
    setSlug('');
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Provision New Customer Organization">
      <div className="space-y-4">
        <div>
          <label className="text-xs font-bold text-slate-700">Organization Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Apex Global Bank"
            className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700">Workspace Slug</label>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="e.g. apex-bank"
            className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700">Subscription Tier</label>
          <select
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ENTERPRISE_PLUS">Enterprise Plus ($4,800/mo)</option>
            <option value="ENTERPRISE">Enterprise Standard ($3,200/mo)</option>
            <option value="COMMERCIAL">Commercial ($1,950/mo)</option>
            <option value="STARTER_PAYG">Starter PAYG ($450/mo)</option>
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCreate}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold shadow-sm"
          >
            Provision Organization
          </button>
        </div>
      </div>
    </Modal>
  );
};
