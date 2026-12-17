import { useCallback, useEffect, useState } from 'react';
import type { TenantOnboardingState } from '@clm/api-client';
import { api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';

/**
 * First-run guide state for the company: whether the setup wizard was finished and
 * whether the "Getting started" card was hidden (saved in tenant settings, so it is the
 * same on every device), plus the facts the checklist ticks itself off from.
 * Only company admins run the setup; others get a short role welcome instead.
 */
export function useOnboarding() {
  const { currentTenant, can, hasProduct } = useAuth();
  const isSetupOwner = can('manageSettings') && hasProduct('CLM');

  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<TenantOnboardingState>({});
  const [alertEmail, setAlertEmail] = useState('');
  const [alertThresholdDays, setAlertThresholdDays] = useState(30);
  const [productCount, setProductCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!currentTenant?.id || !isSetupOwner) {
      setLoaded(true);
      return;
    }
    const [settings, products] = await Promise.all([
      api.tenants.getMySettings().catch(() => null),
      api.workflow.listProducts().catch(() => []),
    ]);
    if (settings) {
      setState(settings.onboarding || {});
      setAlertEmail(settings.alertRecipientEmail || '');
      if (settings.alertThresholdDays > 0) setAlertThresholdDays(settings.alertThresholdDays);
    }
    setProductCount(Array.isArray(products) ? products.length : 0);
    setLoaded(true);
  }, [currentTenant?.id, isSetupOwner]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const save = useCallback(async (change: { wizardDone?: boolean; checklistHidden?: boolean }) => {
    // Show the change at once; the server stores the time.
    const now = new Date().toISOString();
    setState((s) => ({
      ...s,
      ...(change.wizardDone ? { wizardDoneAt: s.wizardDoneAt || now } : {}),
      ...(change.checklistHidden ? { checklistHiddenAt: s.checklistHiddenAt || now } : {}),
    }));
    try {
      const res = await api.tenants.updateMySettings({ onboarding: change });
      if (res?.onboarding) setState(res.onboarding);
    } catch {
      // Not critical: the guide may show once more next time.
    }
  }, []);

  return {
    loaded,
    isSetupOwner,
    wizardDone: Boolean(state.wizardDoneAt),
    checklistHidden: Boolean(state.checklistHiddenAt),
    alertEmail,
    setAlertEmail,
    alertThresholdDays,
    setAlertThresholdDays,
    productCount,
    refresh,
    markWizardDone: () => save({ wizardDone: true }),
    hideChecklist: () => save({ checklistHidden: true }),
  };
}

export type OnboardingHook = ReturnType<typeof useOnboarding>;
