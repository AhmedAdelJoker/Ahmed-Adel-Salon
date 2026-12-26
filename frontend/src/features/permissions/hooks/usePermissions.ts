import { useState, useEffect, useCallback, useMemo } from "react";
import api from "@/services/api";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { ManagedUser } from "@/types/employee";

export type ConfirmAction =
  | { type: "toggle"; payload: ManagedUser; id?: never }
  | { type: "delete"; id: string | number; payload?: never };

export type PermissionsFormData = {
  fullName: string;
  username: string;
  password: string;
  role: string;
  phone: string;
  specialty: string;
  status: string;
  isActive: boolean;
};

const DEFAULT_FORM: PermissionsFormData = {
  fullName: "",
  username: "",
  password: "",
  role: "CASHIER",
  phone: "",
  specialty: "",
  status: "ACTIVE",
  isActive: true,
};

interface RawManagedUser {
  id: number | string;
  full_name?: string;
  username?: string;
  role?: string;
  is_active?: boolean;
}

export function usePermissions() {
  const { t } = useTranslation("owner");
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [formData, setFormData] = useState<PermissionsFormData>({ ...DEFAULT_FORM });

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get("/users");
      const data = res.data;
      const usersList = (Array.isArray(data) ? data : data.items || []) as RawManagedUser[];
      setUsers(
        usersList.map((u) => ({
          id: u.id,
          fullName: u.full_name || u.username,
          username: u.username,
          role: String(u.role || "").toUpperCase(),
          status: u.is_active === false ? "SUSPENDED" : "ACTIVE",
          isActive: u.is_active !== false,
        })),
      );
    } catch (_err) {
      toast.error(t("securityHub.permissions.loadError", { defaultValue: "فشل في تحميل مصفوفة البيانات الأمنية" }));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleEdit = useCallback((user: ManagedUser) => {
    setEditingUser(user);
    setFormData({
      fullName: user.fullName || "",
      username: user.username || "",
      password: "",
      role: user.role || "BARBER",
      phone: user.phone || "",
      specialty: user.specialty || "",
      status: user.status || "ACTIVE",
      isActive: user.isActive ?? true,
    });
    setIsModalOpen(true);
  }, []);

  const handleConfirmAction = useCallback(async () => {
    if (!confirmAction) return;
    try {
      setIsActionLoading(true);
      if (confirmAction.type === "delete") {
        await api.delete(`/users/${confirmAction.id}`);
        toast.success(t("securityHub.permissions.archived", { defaultValue: "تم أرشفة الهوية بنجاح" }));
      } else if (confirmAction.type === "toggle") {
        const user = confirmAction.payload;
        const newStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
        await api.put(`/users/${user.id}`, {
          is_active: newStatus === "ACTIVE",
        });
        toast.success(
          newStatus === "ACTIVE"
            ? t("securityHub.permissions.restored", { defaultValue: "تم استعادة صلاحيات الدخول" })
            : t("securityHub.permissions.suspended", { defaultValue: "تم تعليق الصلاحيات الأمنية" }),
        );
      }
      fetchUsers();
    } catch (_err) {
      toast.error(t("securityHub.permissions.actionError", { defaultValue: "فشل في تنفيذ العملية" }));
    } finally {
      setIsActionLoading(false);
      setConfirmAction(null);
    }
  }, [confirmAction, fetchUsers, t]);

  const handleSubmit = useCallback(async () => {
    try {
      if (
        !formData.fullName ||
        !formData.username ||
        (!editingUser && !formData.password)
      ) {
        toast.error(t("securityHub.permissions.requiredFields", { defaultValue: "يرجى ملء كافة الحقول الأمنية الأساسية" }));
        return;
      }
      setIsActionLoading(true);
      const payload = {
        username: formData.username,
        full_name: formData.fullName,
        password: formData.password || undefined,
        role: String(formData.role || "CASHIER").toLowerCase(),
        is_active: true,
      };
      if (editingUser) {
        await api.put(`/users/${editingUser.id}`, payload);
        toast.success(t("securityHub.permissions.updated", { defaultValue: "تم تحديث بروتوكولات الموظف" }));
      } else {
        await api.post("/users", payload);
        toast.success(t("securityHub.permissions.created", { defaultValue: "تم إنشاء الهوية الأمنية بنجاح" }));
      }
      setIsModalOpen(false);
      fetchUsers();
    } catch (_err) {
      toast.error(getApiErrorMessage(_err, t("securityHub.permissions.saveError", { defaultValue: "حدث خطأ أثناء حفظ التعديلات" })));
    } finally {
      setIsActionLoading(false);
    }
  }, [editingUser, fetchUsers, formData, t]);

  const filteredUsers = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return (Array.isArray(users) ? users : []).filter(
      (u) =>
        (u.fullName?.toLowerCase().includes(term) ||
          u.username?.toLowerCase().includes(term)),
    );
  }, [searchTerm, users]);

  const openCreate = useCallback(() => {
    setEditingUser(null);
    setFormData({
      fullName: "",
      username: "",
      password: "",
      role: "BARBER",
      phone: "",
      specialty: "",
      status: "ACTIVE",
      isActive: true,
    });
    setIsModalOpen(true);
  }, []);

  return {
    users,
    loading,
    isActionLoading,
    searchTerm,
    setSearchTerm,
    isModalOpen,
    setIsModalOpen,
    editingUser,
    confirmAction,
    setConfirmAction,
    formData,
    setFormData,
    filteredUsers,
    fetchUsers,
    handleEdit,
    handleConfirmAction,
    handleSubmit,
    openCreate,
  };
}
