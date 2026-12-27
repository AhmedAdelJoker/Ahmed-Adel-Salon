/** Reception header (moved from ReceptionBoard page, no logic changes). */
import { Monitor, RefreshCw, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PremiumUI";
import LiveUpdatedBadge from "@/components/shared/LiveUpdatedBadge";
import { useAuth } from "@/context/AuthContext";
import { canFastWalkIn } from "@/features/reception/utils/actionGuard";
import { useTranslation } from "react-i18next";

export default function ReceptionHeader({
  connected,
  appointmentsFetching,
  onRefresh,
  onNewTicket,
  updatedAt,
}: {
  connected: boolean;
  appointmentsFetching: boolean;
  onRefresh: () => void;
  onNewTicket?: () => void;
  updatedAt?: number | null;
}) {
  const { t } = useTranslation("reception");
  const { user } = useAuth();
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
          {canFastWalkIn(user?.role) && onNewTicket && (
            <Button
              variant="outline"
              onClick={onNewTicket}
              className="h-11 px-5 rounded-xl font-black text-sm"
            >
              <Ticket size={18} className="ms-2" /> {t("board.new_ticket")}
            </Button>
          )}
        </div>
      }
    />
  );
}
