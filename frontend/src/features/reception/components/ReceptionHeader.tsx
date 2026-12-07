/** Reception header (moved from ReceptionBoard page, no logic changes). */
import { Monitor, RefreshCw, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PremiumUI";
import LiveUpdatedBadge from "@/components/shared/LiveUpdatedBadge";
import { useTranslation } from "react-i18next";

export default function ReceptionHeader({
  connected,
  appointmentsFetching,
  onRefresh,
  onNewClient,
  updatedAt,
}: {
  connected: boolean;
  appointmentsFetching: boolean;
  onRefresh: () => void;
  onNewClient: () => void;
  updatedAt?: number | null;
}) {
  const { t } = useTranslation("reception");
  return (
    <PageHeader className={undefined}
      title={t("board.title")}
      subtitle={t("board.subtitle")}
      badge={connected ? t("board.connected") : t("board.disconnected")}
      icon={Monitor}
      actions={
        <div className="flex items-center gap-3 flex-wrap">
          {/* Connection state lives in the PageHeader badge — one source,
              not a second pill repeating the same message. Liveness of the
              data itself is shown by LiveUpdatedBadge. */}
          <LiveUpdatedBadge updatedAt={updatedAt} className="hidden md:inline-flex" />
          <Button
            variant="outline"
            size="icon"
            onClick={onRefresh}
            aria-label={t("board.refresh")}
            title={t("board.refresh")}
            className="h-11 w-11 rounded-xl"
          >
            <RefreshCw
              size={18}
              className={appointmentsFetching ? "animate-spin" : ""}
            />
          </Button>
          <Button
            onClick={onNewClient}
            className="h-11 px-8 rounded-xl font-black bg-accent text-white shadow-lg shadow-accent/20 hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-3 text-sm"
          >
            <UserPlus size={20} /> {t("board.new_client")}
          </Button>
        </div>
      }
    />
  );
}
