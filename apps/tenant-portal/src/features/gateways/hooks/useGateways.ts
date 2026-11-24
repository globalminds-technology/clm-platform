import { useState, useCallback } from 'react';
import { DeployTargetType, type Gateway } from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api } from '../../../config/api';

export function useGateways() {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollToken, setEnrollToken] = useState<string>('');
  const [isSimulatingHandshake, setIsSimulatingHandshake] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedGatewayForCerts, setSelectedGatewayForCerts] = useState<Gateway | null>(null);
  const [gatewayCerts, setGatewayCerts] = useState<any[]>([]);
  const [isLoadingCerts, setIsLoadingCerts] = useState(false);

  const fetchGateways = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.gateways.list();
      setGateways(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error('Gateways Error', err.message || 'Failed to load gateways.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleDeleteGateway = async (id: string, name: string) => {
    setIsDeleting(true);
    try {
      await api.gateways.delete(id);
      setGateways(prev => prev.filter(g => g.id !== id));
      toast.success('Gateway Deleted', `Removed ${name} from your managed gateways.`);
    } catch (err: any) {
      toast.error('Delete Failed', err.message || 'Could not delete gateway.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteOfflineGateways = async () => {
    setIsDeleting(true);
    try {
      const res = await api.gateways.deleteOffline();
      toast.success('Cleaned Up', `Successfully removed ${res.deletedCount} offline gateway(s).`);
      await fetchGateways();
    } catch (err: any) {
      toast.error('Cleanup Failed', err.message || 'Could not clean up offline gateways.');
    } finally {
      setIsDeleting(false);
    }
  };

  const loadGatewayCerts = async (gw: Gateway) => {
    setSelectedGatewayForCerts(gw);
    setIsLoadingCerts(true);
    setGatewayCerts([]);
    try {
      const certs = await api.gateways.getCertificates(gw.id);
      setGatewayCerts(Array.isArray(certs) ? certs : []);
    } catch (err: any) {
      toast.error('Certificates Load Error', err.message || 'Could not load certificates for gateway.');
    } finally {
      setIsLoadingCerts(false);
    }
  };

  const handleOpenEnrollModal = async () => {
    setShowEnrollModal(true);
    try {
      const res = await api.gateways.enroll({
        name: `gateway-satellite-${Math.random().toString(16).substring(2, 6)}`,
        targetTypesSupported: [DeployTargetType.AWS_ACM, DeployTargetType.NGINX],
      });
      setEnrollToken(res.token);
      toast.info('Gateway Token Ready', 'Generated single-use 24h enrollment token from database.');
    } catch (err: any) {
      const msg = err.message || 'Database error: Could not enroll gateway';
      setEnrollToken('');
      toast.error('Enrollment Failed', msg);
    }
  };

  const handleSimulateHandshake = async () => {
    if (!enrollToken) return;
    setIsSimulatingHandshake(true);
    try {
      const backendUrl = (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';
      const cleanUrl = backendUrl.replace(/\/$/, '');
      const resp = await fetch(`${cleanUrl}/ingress/gateway/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: enrollToken,
          hostname: 'gw-satellite-vpc-01.internal',
          ipAddress: '10.0.1.42',
          version: '1.4.2',
          targetTypesSupported: [DeployTargetType.AWS_ACM, DeployTargetType.NGINX],
        }),
      });

      if (!resp.ok) {
        throw new Error('Handshake rejected by backend control plane');
      }

      toast.success('Gateway Enrolled & Online', 'Zero-trust satellite gateway daemon successfully handshaked.');
      setShowEnrollModal(false);
      await fetchGateways();
    } catch (err: any) {
      toast.error('Handshake Failed', err.message || 'Could not complete handshake.');
    } finally {
      setIsSimulatingHandshake(false);
    }
  };

  return {
    gateways,
    setGateways,
    isLoading,
    isDeleting,
    showEnrollModal,
    setShowEnrollModal,
    enrollToken,
    isSimulatingHandshake,
    selectedGatewayForCerts,
    setSelectedGatewayForCerts,
    gatewayCerts,
    isLoadingCerts,
    fetchGateways,
    handleOpenEnrollModal,
    handleSimulateHandshake,
    handleDeleteGateway,
    handleDeleteOfflineGateways,
    loadGatewayCerts,
  };
}
