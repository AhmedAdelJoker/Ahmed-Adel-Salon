import { Search, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { TableCard } from "@/components/shared/TableCard";
import { Input } from "@/components/ui/input";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { formatDate, getUserName, getRole, getId } from "@/features/security/utils";
import { ROLE_LABELS } from "@/features/security/constants";

type SecurityUser = {
  id?: string | number;
  username?: string;
  email?: string;
  is_active?: boolean;
  full_name?: string;
  fullName?: string;
  display_name?: string;
  role?: string;
  role_name?: string;
  roleName?: string;
  updated_at?: string;
  created_at?: string;
  [key: string]: unknown;
};

export interface UsersPanelTabProps {
  users: SecurityUser[];
  searchTerm: string;
  setSearchTerm: (value: string) => void;
}

export default function UsersPanelTab({ users, searchTerm, setSearchTerm }: UsersPanelTabProps) {
  const { t, i18n } = useTranslation("owner");
  const { pageRows, page, setPage, total } = usePagedRows(users, TABLE_PAGE_SIZE);

  return (
    <TableCard
      title={t("securityHub.users.title")}
      description={t("securityHub.users.desc")}
      count={total}
      tools={
        <div className="relative w-full md:w-80">
          <Search
            className="absolute end-4 top-1/2 -translate-y-1/2 text-content-secondary"
            size={18}
          />
          <Input
            value={searchTerm || ""}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder={t("securityHub.users.search")}
            className="h-11 pe-11 bg-sunken border-line focus:bg-raised"
          />
        </div>
      }
      footer={
        total > TABLE_PAGE_SIZE ? (
          <div className="border-t border-line px-2 py-1">
            <Pagination
              paginator={createPaginationState({ page, size: TABLE_PAGE_SIZE, total })}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={i18n.language.startsWith("ar") ? "ar" : "en"}
            />
          </div>
        ) : undefined
      }
    >
      <div className="overflow-x-auto custom-scrollbar">
        <Table>
          <TableHeader>
            <TableRow className="bg-sunken/50 text-[10px] font-black text-content-secondary">
              <TableHead className="px-4 py-3">{t("securityHub.users.colUser")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.users.colRole")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.users.colStatus")}</TableHead>
              <TableHead className="px-4 py-3">{t("securityHub.users.colUpdated")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageRows.map((user) => {
              const role = getRole(user);
              return (
                <TableRow key={String(getId(user) || user.username || user.email || Math.random())} className="hover:bg-sunken/30">
                  <TableCell>
                    <div>
                      <p className="font-black text-content">
                        {getUserName(user)}
                      </p>
                      <p className="text-xs font-bold text-content-secondary">
                        {String(user?.email || user?.username || "---")}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="rounded-xl px-3 py-1">
                      {ROLE_LABELS[role] || role}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {user?.is_active === false ? (
                      <Badge variant="danger" className="rounded-xl px-3 py-1">
                        {t("securityHub.users.suspended")}
                      </Badge>
                    ) : (
                      <Badge variant="success" className="rounded-xl px-3 py-1">
                        {t("securityHub.users.active")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-content-secondary">
                    {formatDate((user?.updated_at || user?.created_at) as string | null | undefined)}
                  </TableCell>
                </TableRow>
              );
            })}
            {total === 0 ? (
              <TableRow>
                <TableCell colSpan={4}>
                  <EmptyState
                    variant="table"
                    icon={Users}
                    title={t("securityHub.users.emptyTitle")}
                    message={t("securityHub.users.emptyDesc")}
                  />
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </TableCard>
  );
}