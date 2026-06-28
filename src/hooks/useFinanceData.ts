import { useCallback, useEffect, useState } from "react";
import { apiRequest, getFinanceData, type MutateFinanceData } from "../api";
import type { AppData } from "../shared/types";

export const useFinanceData = () => {
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getFinanceData();
      setData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load finance data.");
    } finally {
      setLoading(false);
    }
  }, []);

  const mutate: MutateFinanceData = useCallback(async (path, init) => {
    const next = await apiRequest<AppData>(path, init);
    setData(next);
    setError(null);
    return next;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { data, loading, error, refresh, mutate };
};
