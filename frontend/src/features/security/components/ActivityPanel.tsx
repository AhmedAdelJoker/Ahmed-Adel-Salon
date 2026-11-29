import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { riskKeywords, formatDate } from "@/features/security/utils";

type SecurityLog = {
  id?: string | number;
  action?: string;
  description?: string;
  entity_type?: string;
  created_at?: string;
  createdAt?: string;
  [key: string]: unknown;
};

export interface ActivityPanelProps {
  logs: SecurityLog[];
}

export default function ActivityPanel({ logs }: ActivityPanelProps) {
  const { t } = useTranslation("owner");
  const sensitiveLogs = logs.filter((log) =>
    riskKeywords.test(
      `${String(log?.action ?? "")} ${String(log?.entity_type ?? "")} ${String(log?.description ?? "")}`,
    ),
  );

  return (
    <Card className="overflow-hidden rounded-3xl border border-line bg-raised shadow-sm">
      <div className="border-b border-line p-5">
        <h2 className="text-xl font-black text-content">
          {t("securityHub.activity.title")}
        </h2>
        <p className="mt-1 text-xs font-bold text-content-secondary">
          {t("securityHub.activity.desc")}
        </p>
      </div>
      <div className="overflow-x-auto custom-scrollbar">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-4 py-3">{t("securityHub.activity.colAction")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.activity.colDesc")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.activity.colEntity")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.activity.colTime")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sensitiveLogs.map((log) => (
              <TableRow key={String(log.id || `${log.action}-${log.created_at}`)} className="hover:bg-sunken/30">
                <TableCell>
                  <Badge variant="warning" className="rounded-xl px-3 py-1">
                    {log.action || t("securityHub.activity.fallbackAction")}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-105 truncate font-bold text-content">
                  {log.description || t("securityHub.activity.fallbackDesc")}
                </TableCell>
                <TableCell className="text-xs text-content-secondary">
                  {log.entity_type || t("securityHub.activity.fallbackEntity")}
                </TableCell>
                <TableCell className="text-xs text-content-secondary">
                  {formatDate((log.created_at || log.createdAt) as string | null | undefined)}
                </TableCell>
              </TableRow>
            ))}
            {sensitiveLogs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4}>
                  <EmptyState
                    variant="table"
                    icon={ShieldCheck}
                    title={t("securityHub.activity.emptyTitle")}
                    message={t("securityHub.activity.emptyDesc")}
                  />
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}