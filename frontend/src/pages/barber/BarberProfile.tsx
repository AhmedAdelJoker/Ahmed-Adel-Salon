import { useAuth } from "@/context/AuthContext";
import { PageShell } from "@/components/shared/PageShell";
import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { User, Bell, Shield, Palette, ArrowLeft } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { staticURL } from "@/services/api";
import { validateImageSize } from "@/lib/media/upload";
import { adaptObject } from "@/services/apiAdapter";
import { ProfileTab } from "@/features/barber-profile";
import { NotificationsTab } from "@/features/barber-profile";
import { SecurityTab } from "@/features/barber-profile";
import type {
  BarberProfileForm,
  NotificationsState,
  SecurityState,
} from "@/features/barber-profile/types";

interface BarberProfileResponse {
  full_name?: string;
  phone?: string;
  email?: string;
  address?: string;
  bio?: string;
  commission_rate?: number | string;
  avatar_url?: string;
}

const BarberProfile = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("profile");
  const [loading, setLoading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarLoading, setAvatarLoading] = useState(false);

  const [profile, setProfile] = useState<BarberProfileForm>({
    full_name: (user?.full_name as string) || "",
    phone: (user?.phone) || "",
    email: (user?.email as string) || "",
    address: "",
    bio: "",
    commission_rate: Number(user?.commission_rate) || 15,
    avatar_url: (user?.avatar_url) || "",
  });

  const [notifications, setNotifications] = useState<NotificationsState>({
    new_appointment: true,
    appointment_reminder: true,
    appointment_cancelled: true,
    shift_reminder: true,
    tips: true,
    marketing: false,
  });

  const [security, setSecurity] = useState<SecurityState>({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });

  useEffect(() => {
    if (user?.barber_id) {
      loadProfile();
    }
  }, [user]);

  const loadNotifications = async () => {
    try {
      const res = await api.get(`/barber/notification-settings`);
      const data = adaptObject(res, {}) as {
        notifications?: Partial<NotificationsState>;
      };
      if (data.notifications) {
        setNotifications((prev) => ({ ...prev, ...data.notifications }));
      }
    } catch (err) {
      // Defaults stay: an unreadable preference row must not blank the page.
      console.error("Notification settings load error:", err);
    }
  };

  const loadProfile = async () => {
    try {
      void loadNotifications();
      const barberId = user?.barber_id ?? user?.id;
      const res = await api.get(`/barbers/${barberId}`);

      const data = adaptObject(res, {}) as BarberProfileResponse;
      setProfile({
        full_name: data?.full_name || (user?.full_name as string) || "",
        phone: data?.phone || (user?.phone) || "",
        email: data?.email || (user?.email as string) || "",
        address: data?.address || "",
        bio: data?.bio || "",
        commission_rate: Number(data?.commission_rate) || Number(user?.commission_rate) || 15,
        avatar_url: data?.avatar_url || ((user?.avatar_url) || ""),
      });
    } catch (err) {
      console.error("Profile load error:", err);
    }
  };

  const handleSaveProfile = async () => {
    try {
      setLoading(true);
      const barberId = user?.barber_id ?? user?.id;
      await api.put(`/barbers/${barberId}`, profile);
      await refreshUser();
      toast.success("تم حفظ الملف الشخصي");
    } catch (_err) {
      toast.error("فشل الحفظ");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNotifications = async () => {
    try {
      await api.put(`/barber/notification-settings`, notifications);
      toast.success("تم حفظ إعدادات الإشعارات");
    } catch (_err) {
      toast.error("فشل الحفظ");
    }
  };

  const handleSaveSecurity = async () => {
    if (security.new_password !== security.confirm_password) {
      return toast.error("كلمة المرور غير متطابقة");
    }
    try {
      await api.post("/auth/change-password", {
        current_password: security.current_password,
        new_password: security.new_password,
      });
      setSecurity({
        current_password: "",
        new_password: "",
        confirm_password: "",
      });
      toast.success("تم تغيير كلمة المرور");
    } catch (_err) {
      toast.error("فشل تغيير كلمة المرور");
    }
  };

  /**
   * Upload the barber's own photo.
   *
   * This was `FileReader.readAsDataURL` and nothing else: the preview was
   * shown, the save sent no image field, and the data URL was thrown away — so
   * picking a photo appeared to work and changed nothing. It now posts the file
   * and stores the path the server gives back.
   */
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!validateImageSize(file)) {
      e.target.value = "";
      return;
    }

    // Instant local preview so the barber sees their pick immediately.
    const localPreview = URL.createObjectURL(file);
    setAvatarPreview(localPreview);
    setAvatarLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post("/barbers/upload-image", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const url = res.data?.url;
      if (!url) throw new Error("لم يتم إرجاع رابط الصورة من الخادم");

      setProfile((prev) => ({ ...prev, avatar_url: url }));
      // Swap the blob preview for the stored path, cache-busted so a re-upload
      // of the same bytes is not served from cache.
      const resolved = url.startsWith("http") ? url : `${staticURL}${url}`;
      setAvatarPreview(`${resolved}${resolved.includes("?") ? "&" : "?"}t=${Date.now()}`);
      await refreshUser();
      toast.success("تم رفع الصورة بنجاح");
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { detail?: unknown } }; message?: string };
      const msg = apiErr?.response?.data?.detail || apiErr?.message || "فشل رفع الصورة";
      toast.error(String(msg));
      setAvatarPreview(null);
    } finally {
      setAvatarLoading(false);
      URL.revokeObjectURL(localPreview);
      e.target.value = "";
    }
  };

  return (
    <div>
      <PageShell contained>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10"
              onClick={() => navigate("/barber")}
            >
              <ArrowLeft size={20} />
            </Button>
            <div>
              <h1 className="text-2xl font-black text-content">ملفي الشخصي</h1>
              <p className="text-sm text-content-secondary">إدارة حسابك وإعداداتك</p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="grid w-full grid-cols-4 rounded-2xl bg-raised border border-line p-1">
            <TabsTrigger
              value="profile"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <User size={14} className="ms-1.5" /> الملف الشخصي
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <Bell size={14} className="ms-1.5" /> الإشعارات
            </TabsTrigger>
            <TabsTrigger
              value="security"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <Shield size={14} className="ms-1.5" /> الأمان
            </TabsTrigger>
            <TabsTrigger
              value="appearance"
              className="rounded-xl font-black text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <Palette size={14} className="ms-1.5" /> المظهر
            </TabsTrigger>
          </TabsList>

          <ProfileTab
            profile={profile}
            setProfile={setProfile}
            avatarPreview={avatarPreview}
            avatarLoading={avatarLoading}
            onAvatarChange={handleAvatarChange}
            loading={loading}
            onSaveProfile={handleSaveProfile}
            onLoadProfile={loadProfile}
            user={user}
          />
          <NotificationsTab
            notifications={notifications}
            setNotifications={setNotifications}
            onSaveNotifications={handleSaveNotifications}
          />
          <SecurityTab
            security={security}
            setSecurity={setSecurity}
            onSaveSecurity={handleSaveSecurity}
          />
            <TabsContent value="appearance" className="space-y-4">
              <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
                <h3 className="text-sm font-black text-content mb-2 flex items-center gap-2">
                  <Palette size={16} className="text-accent" /> المظهر
                </h3>
                <p className="text-sm text-content-secondary leading-relaxed mb-4">
                  السمة والكثافة والحركة تُدار من صفحة الإعدادات الموحّدة لكل
                  الأدوار، وتُحفَظ على حسابك وجهازك معًا — لا توجد نسخة محلية
                  منفصلة هنا.
                </p>
                <Button
                  onClick={() => navigate("/settings?tab=appearance")}
                  className="h-11 rounded-xl px-6 text-xs font-black"
                >
                  فتح إعدادات المظهر
                </Button>
              </div>
            </TabsContent>
          </Tabs>
      </PageShell>
    </div>
  );
};
export default BarberProfile;
