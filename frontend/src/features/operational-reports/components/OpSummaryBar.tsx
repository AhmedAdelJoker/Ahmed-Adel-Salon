import { OpKpiCell } from "@/features/operational-reports/components/OpPrimitives";
import type { OpSummaryMetric } from "@/features/operational-reports/types";

/**
 * The executive summary strip: five headline figures with sparklines and
 * definition popovers, laid out like a bank dashboard's KPI row.
 */
export function OpSummaryBar({
  title,
  subtitle,
  metrics,
  onMetricClick,
}: {
  title: string;
  subtitle?: string;
  metrics: OpSummaryMetric[];
  onMetricClick?: (metric: OpSummaryMetric) => void;
}) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/20 bg-raised/90 shadow-premium backdrop-blur-sm" aria-labelledby="oprep-summary-title">
      <div className="border-b border-line px-5 py-4 sm:px-6 sm:py-5 lg:px-8">
        <h2 id="oprep-summary-title" className="text-2xl font-black text-content sm:text-3xl lg:text-[28px]">
          {title}
        </h2>
        {subtitle && <p className="mt-1 max-w-3xl text-xs font-bold text-content-secondary sm:text-sm">{subtitle}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-5 sm:gap-4 lg:gap-5">
        {metrics.map((metric, index) => (
          <OpKpiCell
            key={index}
            icon={metric.icon}
            label={metric.label}
            value={metric.value}
            delta={metric.delta}
            percent={metric.percent}
            hint={metric.hint}
            definition={metric.definition}
            accent={metric.accent}
            series={metric.series}
            size="lg"
            onClick={metric.tab && onMetricClick ? () => onMetricClick(metric) : undefined}
          />
        ))}
      </div>
    </section>
  );
}
