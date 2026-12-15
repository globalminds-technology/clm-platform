import React, { useEffect, useState } from 'react';
import { toast } from '@clm/ui';
import type { TenantProductState } from '@clm/shared-types';
import { api } from '../../../config/api';

/** Owner area: platform products switched on for one tenant. */
export const TenantProducts: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const [products, setProducts] = useState<TenantProductState[] | null>(null);
  useEffect(() => {
    api.account.tenantProducts(tenantId).then(setProducts).catch(() => setProducts([]));
  }, [tenantId]);
  if (!products) return <span className="text-[11px] text-slate-400">...</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {products.map((p) => (
        <button
          key={p.code}
          disabled={p.status !== 'AVAILABLE'}
          title={p.status === 'AVAILABLE' ? `Turn ${p.name} ${p.enabled ? 'off' : 'on'}` : 'Coming soon'}
          onClick={() =>
            api.account
              .setTenantProduct(tenantId, p.code, !p.enabled)
              .then(setProducts)
              .catch((e: any) => toast.error('Could not change the product', e?.message || ''))
          }
          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer disabled:cursor-default ${
            p.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'
          }`}
        >
          {p.code}
        </button>
      ))}
    </div>
  );
};
