import { ShieldCheck, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

type Props = {
  onCreate: () => void;
};

export default function PermissionsHeader({ onCreate }: Props) {
  const { t } = useTranslation("owner");
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-lg shadow-accent/20">
          <ShieldCheck className="h-7 w-7" strokeWidth={2} />
        </div>
        <div className="space-y-1">
          <h1 className="text-2xl font-black tracking-tight text-content md:text-3xl">
            {t("securityHub.permissions.headerTitle")}
          </h1>
          <p className="text-sm font-medium text-content-secondary">
            {t("securityHub.permissions.headerDesc")}
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="primary"
        onClick={onCreate}
        className="h-11 rounded-xl px-6 font-black shadow-lg shadow-accent/20"
      >
        <Plus className="ms-2" size={18} strokeWidth={2.5} />
        {t("securityHub.permissions.addUser")}
      </Button>
    </div>
  );
}
