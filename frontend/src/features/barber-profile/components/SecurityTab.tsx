import * as React from "react";
import { useNavigate } from "react-router-dom";
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Shield } from "lucide-react";
import type { SecurityState } from "@/features/barber-profile/types";

interface SecurityTabProps {
  security: SecurityState;
  setSecurity: React.Dispatch<React.SetStateAction<SecurityState>>;
  onSaveSecurity: () => unknown | Promise<unknown>;
}

export const SecurityTab = ({ security, setSecurity, onSaveSecurity }: SecurityTabProps) => {
  const navigate = useNavigate();
  return (
    <TabsContent value="security" className="space-y-4">
      <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
        <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
          <Shield size={16} className="text-accent" /> تغيير كلمة المرور
        </h3>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary">
              كلمة المرور الحالية
            </label>
            <Input
              type="password"
              value={security.current_password}
              onChange={(e) =>
                setSecurity({
                  ...security,
                  current_password: e.target.value,
                })
              }
              className="h-10 rounded-xl"
              placeholder="••••••••"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary">
              كلمة المرور الجديدة
            </label>
            <Input
              type="password"
              value={security.new_password}
              onChange={(e) => setSecurity({ ...security, new_password: e.target.value })}
              className="h-10 rounded-xl"
              placeholder="كلمة مرور قوية"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-content-secondary">
              تأكيد كلمة المرور الجديدة
            </label>
            <Input
              type="password"
              value={security.confirm_password}
              onChange={(e) =>
                setSecurity({
                  ...security,
                  confirm_password: e.target.value,
                })
              }
              className="h-10 rounded-xl"
              placeholder="••••••••"
            />
          </div>
        </div>
        <Button onClick={onSaveSecurity} className="w-full">
          تغيير كلمة المرور
        </Button>
      </div>

      {/* The 2FA switch and "danger zone" that used to live here were dead
          controls: neither was wired to anything. Real enrollment lives in
          the unified settings security tab, so this card points there
          instead of pretending to manage it locally. */}
      <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
        <h3 className="text-sm font-black text-content mb-2 flex items-center gap-2">
          <Shield size={16} className="text-accent" /> المصادقة الثنائية والجلسات
        </h3>
        <p className="text-sm text-content-secondary leading-relaxed mb-4">
          تفعيل التحقق بخطوتين وإدارة جلساتك تتم من صفحة الإعدادات الموحّدة،
          حيث توجد لوحة التسجيل الحقيقية.
        </p>
        <Button
          variant="outline"
          onClick={() => navigate("/settings?tab=security")}
          className="h-11 rounded-xl px-6 text-xs font-black"
        >
          فتح إعدادات الأمان
        </Button>
      </div>
    </TabsContent>
  );
};
