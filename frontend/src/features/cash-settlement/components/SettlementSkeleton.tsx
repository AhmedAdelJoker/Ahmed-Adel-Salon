



import { PageShell } from "@/components/shared/PageShell";










export function SettlementSkeleton({ title }: { title: string }) {
  return (
    <PageShell aria-busy="true" aria-label={title}>
      <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-sunken" />
      <div className="h-20 animate-pulse rounded-2xl bg-sunken" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-32 animate-pulse rounded-2xl bg-sunken" />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-2xl bg-sunken" />
      <span className="sr-only">{title}</span>
    </PageShell>
  );
}

