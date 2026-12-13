/**
 * Chart granularity (day/week/month buckets) over the daily series.
 * Bucketing is pure (financialAnalytics.bucketTrends); this hook only
 * owns the selection state so both trend charts behave identically.
 */
import { useMemo, useState } from "react";

import { bucketTrends, type TrendGranularity } from "@/lib/money/financialAnalytics";
import type { TrendPoint } from "@/types/reports";

export function useTrendGranularity(trends: TrendPoint[], previousTrends: TrendPoint[]) {
  const [granularity, setGranularity] = useState<TrendGranularity>("day");

  const bucketed = useMemo(() => bucketTrends(trends, granularity), [trends, granularity]);
  const bucketedPrevious = useMemo(
    () => bucketTrends(previousTrends, granularity),
    [previousTrends, granularity],
  );

  return { granularity, setGranularity, bucketed, bucketedPrevious };
}

export default useTrendGranularity;
