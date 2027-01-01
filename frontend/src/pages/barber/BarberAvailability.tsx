import { PageShell } from "@/components/shared/PageShell";
import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { toast } from "react-hot-toast";
import { getApiErrorMessage } from "@/lib/core/utils";
import {
  Calendar,
  Sun,
  Save,
  Palmtree,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/core/utils";
import { Label } from "@/components/ui/label";
import api from "@/services/api";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const DAYS_AR = [
  { key: "sunday", label: "الأحد", short: "أحد" },
  { key: "monday", label: "الإثنين", short: "اثنين" },
  { key: "tuesday", label: "الثلاثاء", short: "ثلاثاء" },
  { key: "wednesday", label: "الأربعاء", short: "أربعاء" },
  { key: "thursday", label: "الخميس", short: "خميس" },
  { key: "friday", label: "الجمعة", short: "جمعة" },
  { key: "saturday", label: "السبت", short: "سبت" },
];

/**
 * My weekly working hours.
 *
 * The page used to also carry a "vacations and rest days" section that wrote
 * to `/barber/time-off` — a *second, unapproved* leave system next to
 * `/barber-presence/leaves` (طبقه على الطلبات، أوسع مدى، نوع حقيقي، وبطاقة
 * موافقة من الإدارة). Writing a 3-day vacation there stored one day and the
 * type select silently reset to "vacation" on every load. Leave requests now
 * have exactly one home: /barber/requests. The old endpoint stays on the
 * server for existing rows while the migration runs, but this page no longer
 * writes to it.
 */
const BarberAvailability = () => {
  const navigate = useNavigate();

  const [workingHours, setWorkingHours] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const hoursRes = await api.get("/barber/working-hours");
      setWorkingHours(hoursRes.data?.working_hours || {});
    } catch (err) {
      // The week grid is not usable as zeros-closed, so say so rather than
      // silently rendering a closed week.
      toast.error(getApiErrorMessage(err, "تعذر تحميل ساعات العمل"));
      console.error("Fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleDayChange = (day: string, field: string, value: unknown) => {
    setWorkingHours((prev) => ({
      ...prev,
      [day]: { ...prev[day], [field]: value },
    }));
  };

  const handleSaveHours = async () => {
    try {
      setSaving(true);
      await api.post("/barber/working-hours", { working_hours: workingHours });
      toast.success("تم حفظ ساعات العمل");
      fetchData();
    } catch (err) {
      // Success or failure used to land in the console only, so the barber
      // never knew whether their week was actually saved.
      toast.error(getApiErrorMessage(err, "تعذر حفظ ساعات العمل"));
      console.error("Save error:", err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageShell contained>
        <PageHeader
          title="ساعات العمل"
          subtitle="جدول عملك الأسبوعي — الإجازات تُطلب من صفحة «طلباتي»"
          badge="الجدولة"
          icon={Calendar}
          className={undefined}
          actions={
            <Button
              className="h-10 rounded-xl px-4"
              onClick={handleSaveHours}
              loading={saving}
            >
              <Save size={14} className="ms-1.5" /> حفظ التغييرات
            </Button>
          }
        />

        {/* Working Hours */}
        <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-sm font-black text-content flex items-center gap-2">
              <Sun size={16} className="text-warning" /> ساعات العمل الأسبوعية
            </h3>
            <Badge className="h-6 px-3 text-[9px] font-black" variant="outline">
              يتكرر أسبوعياً
            </Badge>
          </div>

          <div className="space-y-3">
            {DAYS_AR.map((day, dayIndex) => {
              const hours = workingHours[day.key] || {
                is_open: true,
                open_time: "09:00",
                close_time: "22:00",
              };
              return (
                <motion.div
                  key={day.key}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: dayIndex * 0.03 }}
                  className="flex items-center gap-3 p-3 rounded-xl bg-sunken/50 hover:bg-sunken transition-colors"
                >
                  <div className="w-20 text-right">
                    <span className="text-xs font-black text-content">
                      {day.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-1">
                    <div className="flex items-center gap-2">
                      <Label className="text-xs font-bold text-content-secondary">
                        مفتوح
                      </Label>
                      {/* No `disabled={!hours.is_open}` here: with GET
                          defaulting an unconfigured day to is_open=false, a
                          disabled switch made a closed day impossible to
                          reopen — a new barber could not configure any day
                          at all. The switch is the control that opens the
                          day; the time inputs below stay gated. */}
                      <Switch
                        checked={hours.is_open !== false}
                        onCheckedChange={(checked) =>
                          handleDayChange(day.key, "is_open", checked)
                        }
                        aria-label={`${day.label} — فتح/إغلاق`}
                      />
                    </div>
                    <div
                      className={cn(
                        "flex items-center gap-1",
                        hours.is_open === false && "opacity-50",
                      )}
                    >
                      <Label className="text-xs font-bold text-content-secondary">من</Label>
                      <Input
                        type="time"
                        value={hours.open_time}
                        onChange={(e) =>
                          handleDayChange(day.key, "open_time", e.target.value)
                        }
                        className="h-8 w-24 text-xs font-bold"
                        disabled={hours.is_open === false}
                      />
                      <Label className="text-xs font-bold text-content-secondary">
                        إلى
                      </Label>
                      <Input
                        type="time"
                        value={hours.close_time}
                        onChange={(e) =>
                          handleDayChange(day.key, "close_time", e.target.value)
                        }
                        className="h-8 w-24 text-xs font-bold"
                        disabled={hours.is_open === false}
                      />
                    </div>
                    {hours.is_open === false && (
                      <Badge
                        variant="secondary"
                        className="h-5 text-[8px] font-black"
                      >
                        عطلة
                      </Badge>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Leave pointer — the one door for vacation requests (CONS-02). */}
        <div className="rounded-2xl border border-info/20 bg-info-soft p-5 shadow-soft">
          <div className="flex items-start gap-4">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-info/10 flex items-center justify-center">
              <Palmtree size={20} className="text-info" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-black text-content mb-1">
                الإجازات والراحات
              </h3>
              <p className="text-xs font-bold text-content-secondary leading-relaxed">
                طلبات الإجازة (مدى كامل، إجازة سنوية/مرضية/راحة) تُقدَّم من
                صفحة «طلباتي»، وتراجعها الإدارة. كانت تُسجَّل هنا قديمًا بيومٍ
                واحد وبلا موافقة، فصارت صفحة واحدة هي المصدر.
              </p>
            </div>
            <Button
              variant="outline"
              className="h-10 shrink-0 rounded-xl px-4 text-xs font-black"
              onClick={() => navigate("/barber/requests")}
            >
              طلب إجازة
            </Button>
          </div>
        </div>
      </PageShell>
    </div>
  );
};
export default BarberAvailability;