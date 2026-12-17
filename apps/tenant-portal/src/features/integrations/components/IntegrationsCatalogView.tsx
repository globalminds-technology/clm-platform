import React, { useState } from 'react';
import { Search, ShieldCheck, Star, Globe2, Zap, Cloud, Building2, type LucideIcon } from 'lucide-react';
import { type CaIntegration, type CloudAccount } from '@clm/shared-types';
import { InfoBubble, toast, AnimatedPillTabs } from '@clm/ui';
import { CATALOG_PROVIDERS, INTEGRATION_SECTIONS, type ProviderCatalogItem, type IntegrationCategory } from '../types';

const SECTION_ICONS: Record<IntegrationCategory, LucideIcon> = {
  PUBLIC_CA: Globe2,
  ACME: Zap,
  CLOUD: Cloud,
  PRIVATE_PKI: Building2,
};

const countIn = (cat: IntegrationCategory) => CATALOG_PROVIDERS.filter((p) => p.category === cat).length;
import { IntegrationCard } from './IntegrationCard';
import { ConnectCaModal } from './ConnectCaModal';
import { api } from '../../../config/api';

interface IntegrationsCatalogViewProps {
  caIntegrations: CaIntegration[];
  cloudAccounts?: CloudAccount[];
  onIntegrationsUpdated: () => void;
}

export const IntegrationsCatalogView: React.FC<IntegrationsCatalogViewProps> = ({
  caIntegrations,
  cloudAccounts = [],
  onIntegrationsUpdated,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<IntegrationCategory | 'ALL' | 'CONNECTED'>('ALL');
  const [selectedProviderToConnect, setSelectedProviderToConnect] = useState<ProviderCatalogItem | null>(null);

  // Set default CA
  const handleSetDefault = async (id: string) => {
    try {
      await api.caIntegrations.setDefault(id);
      toast.success('Default CA Updated', 'Automated renewals will now prioritize this Certificate Authority.');
      onIntegrationsUpdated();
    } catch (err: any) {
      toast.error('Update Failed', err.message || 'Could not update default CA.');
    }
  };

  // Disconnect CA
  const handleDelete = async (id: string, name: string) => {
    try {
      await api.caIntegrations.delete(id);
      toast.success('Integration Disconnected', `Removed ${name} from tenant configuration.`);
      onIntegrationsUpdated();
    } catch (err: any) {
      toast.error('Delete Failed', err.message || 'Could not remove integration.');
    }
  };

  // Filter providers based on search query & active category tab
  const filteredProviders = CATALOG_PROVIDERS.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.tagline.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.categoryLabel.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (selectedCategory === 'ALL') return true;
    if (selectedCategory === 'CONNECTED') {
      return caIntegrations.some((c) => c.provider === item.provider);
    }
    return item.category === selectedCategory;
  });

  const isConnected = (item: ProviderCatalogItem) => caIntegrations.some((c) => c.provider === item.provider);
  const sections = INTEGRATION_SECTIONS.map((sec) => ({
    ...sec,
    items: filteredProviders.filter((p) => p.category === sec.id),
  })).filter((sec) => sec.items.length > 0);

  const defaultCa = caIntegrations.find((c) => c.isDefault);

  return (
    <div className="space-y-6 pb-12 pr-3">
      {/* Top Header Card */}
      <div className="bg-white rounded-[28px] soft-card p-6 border border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold text-[#0F172A] tracking-tight">Integrations &amp; Certificate Authorities</h2>
            <InfoBubble
              title="PKI Integrations Hub"
              content="Connect commercial public CAs, automated ACME RFC 8555 directories, and private enterprise PKIs for zero-downtime certificate issuance."
              position="bottom"
            />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Enterprise CA directory &bull; All credentials encrypted via AES-256-GCM envelope encryption
          </p>
        </div>

        {/* Stats Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-2 text-xs font-bold text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>{caIntegrations.length} Connected Authorities</span>
          </div>
          {defaultCa && (
            <div className="px-3.5 py-2 rounded-2xl bg-blue-50 border border-blue-100 flex items-center gap-1.5 text-xs font-bold text-blue-700">
              <Star className="h-3.5 w-3.5 fill-blue-600 text-blue-600" />
              <span>Default: {defaultCa.name}</span>
            </div>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search DigiCert, Let's Encrypt, AWS, Sectigo, MSCA..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 rounded-2xl bg-white border border-slate-200 text-xs focus:outline-none focus:border-blue-600 shadow-2xs font-medium text-slate-700 placeholder:text-slate-400"
          />
        </div>

        {/* Category Filter Pills */}
        <AnimatedPillTabs
          options={[
            { value: 'ALL' as const, label: `All (${CATALOG_PROVIDERS.length})` },
            { value: 'PUBLIC_CA' as const, label: `Public CAs (${countIn('PUBLIC_CA')})` },
            { value: 'ACME' as const, label: `Free & ACME (${countIn('ACME')})` },
            { value: 'CLOUD' as const, label: `Cloud (${countIn('CLOUD')})` },
            { value: 'PRIVATE_PKI' as const, label: `Private CAs (${countIn('PRIVATE_PKI')})` },
            { value: 'CONNECTED' as const, label: `Connected (${caIntegrations.length})` },
          ]}
          value={selectedCategory}
          onChange={(v) => setSelectedCategory(v as any)}
          className="bg-white border border-slate-200 shadow-2xs"
        />
      </div>

      {/* One card per section, so each group stands on its own. */}
      {sections.map((sec) => {
        const Icon = SECTION_ICONS[sec.id];
        const connectedHere = sec.items.filter(isConnected).length;
        return (
          <section
            key={sec.id}
            aria-labelledby={`int-sec-${sec.id}`}
            className="bg-white rounded-[28px] soft-card border border-slate-100 p-5 sm:p-6"
          >
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-brand-gradient text-white flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 id={`int-sec-${sec.id}`} className="text-[15px] font-extrabold text-[#0F172A] tracking-tight">
                    {sec.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{sec.description}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-bold shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-600">
                  {sec.items.length} available
                </span>
                {connectedHere > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                    {connectedHere} connected
                  </span>
                )}
              </div>
            </header>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3.5">
              {sec.items.map((item) => (
                <IntegrationCard
                  key={item.provider}
                  item={item}
                  connectedList={caIntegrations}
                  onConnect={(prov) => setSelectedProviderToConnect(prov)}
                  onSetDefault={handleSetDefault}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          </section>
        );
      })}

        {
          filteredProviders.length === 0 && (
            <div className="p-12 text-center bg-white rounded-3xl border border-slate-100 soft-card space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center mx-auto">
                <Search className="h-6 w-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-800">No Integrations Matched "{searchQuery}"</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Try adjusting your search query or reset the filter pills above to view all supported providers.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('ALL');
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          )
        }

      {/* Modal to Connect/Add credentials */}
      <ConnectCaModal
        isOpen={!!selectedProviderToConnect}
        onClose={() => setSelectedProviderToConnect(null)}
        selectedProvider={selectedProviderToConnect}
        cloudAccounts={cloudAccounts}
        onSuccess={onIntegrationsUpdated}
      />
    </div>
  );
};
