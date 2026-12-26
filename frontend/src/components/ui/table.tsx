import * as React from "react";
import { cn } from "@/lib/core/utils";

function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="premium-table custom-scrollbar relative w-full max-w-full overflow-auto rounded-[1.1rem] border border-line bg-raised shadow-sm sm:rounded-[1.4rem]">
      <table
        className={cn(
          "w-full min-w-[720px] caption-bottom table-auto text-sm",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      // The table body scrolls inside the wrapper, so the header has to stick
      // to the top of that scroll container or the column names vanish.
      className={cn("premium-table__head sticky top-0 z-10 [&_tr]:border-b", className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  );
}

function TableFooter({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot
      className={cn(
        "border-t border-line bg-accent/5 font-black text-content",
        className,
      )}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        "min-h-[44px] border-b border-line transition-[background-color,transform] duration-300 hover:bg-accent/5 data-[state=selected]:bg-accent/5",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, scope, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      // Phase 2 a11y: header cells are column headers by default —
      // callers rarely remembered `scope`, screen readers did notice.
      scope={scope ?? "col"}
      className={cn(
        "min-h-[calc(var(--density-control-h)_-_0.25rem)] px-[var(--density-cell-x)] text-start align-middle text-[11px] font-black uppercase tracking-normal text-content-tertiary [&:has([role=checkbox])]:pe-0",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn(
        "px-[var(--density-cell-x)] py-[var(--density-cell-y)] align-middle font-bold leading-relaxed text-content tabular-nums [&:has([role=checkbox])]:pe-0",
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption
      className={cn(
        "mt-4 text-sm font-bold text-content-tertiary",
        className,
      )}
      {...props}
    />
  );
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
