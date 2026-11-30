import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';

interface Advertisement {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  targetUrl: string;
  adType: 'model1' | 'model2' | 'model3';
  status: string;
  impressions: number;
  clicks: number;
  ctr: number;
}

interface UseAdvertisementsOptions {
  placement?: string;
  autoFetch?: boolean;
}

export const useAdvertisements = (options: UseAdvertisementsOptions = {}) => {
  const { placement = 'jobs_list', autoFetch = true } = options;
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get(
        '/api/advertisements/active',
        {
          params: { placement },
        }
      );
      setAds(response.data.data);
    } catch (err: any) {
      console.error('Error fetching advertisements:', err);
      setError(err.response?.data?.message || 'Failed to fetch advertisements');
    } finally {
      setLoading(false);
    }
  }, [placement]);

  useEffect(() => {
    if (autoFetch) {
      fetchAds();
    }
  }, [autoFetch, fetchAds]);

  // Una vista por aviso en cada visita a la pantalla. El inicio vuelve a pedir la lista y dibuja las tarjetas de nuevo: cada tarjeta nueva contaba otra vista
  // (una sola visita sumaba 3), y ese número es el que ve quien anuncia.
  const yaContados = useRef(new Set<string>());
  const recordImpression = useCallback(async (adId: string) => {
    if (yaContados.current.has(adId)) return;
    yaContados.current.add(adId);
    try {
      await axios.post(`/api/advertisements/${adId}/impression`);
    } catch (err) {
      console.error('Error recording impression:', err);
    }
  }, []);

  const recordClick = useCallback(async (adId: string) => {
    try {
      await axios.post(`/api/advertisements/${adId}/click`);
    } catch (err) {
      console.error('Error recording click:', err);
    }
  }, []);

  return {
    ads,
    loading,
    error,
    fetchAds,
    recordImpression,
    recordClick,
  };
};
