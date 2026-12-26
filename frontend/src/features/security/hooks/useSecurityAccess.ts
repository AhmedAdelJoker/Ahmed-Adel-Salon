import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import {
  SECURITY_SETTINGS_STORAGE_KEY,
  DEFAULT_SECURITY_SYNC_STATUS,
} from "@/features/security/constants";
import {
  captureRequest,
  asArray,
  readStoredSecuritySettings,
  sanitizeSecuritySettings,
  getUserName,
  getRole,
  riskKeywords,
} from "@/features/security/utils";

export type SecuritySuggestion = {
  id?: number | string;
  action?: string;
  entity_type?: string;
  description?: string;
  user_name?: string | null;
  created_at?: string | null;
};

export function useSecurityAccess() {
  const { t } = useTranslation("owner");
  const [usersLoading, setUsersLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [suggestions, setSuggestions] = useState<SecuritySuggestion[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  const [settings, setSettings] = useState(() => readStoredSecuritySettings());
  const [syncStatus, setSyncStatus] = useState(DEFAULT_SECURITY_SYNC_STATUS);
  const [dirty, setDirty] = useState(false);
  const initialSettingsRef = useRef<string>(
    (() => {
      try {
        return JSON.stringify(settings);
      } catch {
        return "";
      }
    })(),
  );

  const tabs = useMemo(
    () => [
      { id: "overview", label: t("securityHub.tabs.overview"), icon: "Shield" },
      { id: "users", label: t("securityHub.tabs.users"), icon: "Users" },
      { id: "policies", label: t("securityHub.tabs.policies"), icon: "Lock" },
      { id: "activity", label: t("securityHub.tabs.activity"), icon: "Activity" },
      { id: "suggestions", label: t("securityHub.tabs.suggestions"), icon: "Lightbulb" },
    ],
    [t],
  );

  const updateSetting = useCallback(
    (key: string, value: any) => {
      const next = { ...settings, [key]: value };
      setSettings(next);
      try {
        setDirty(JSON.stringify(next) !== initialSettingsRef.current);
      } catch {
        setDirty(true);
      }
    },
    [settings],
  );

  const exportSecurityReport = useCallback(() => {
    toast.success(t("securityHub.exporting"));
    try {
      const headers = ["ID", "Action", "Description", "Entity Type", "Date"];
      const rows = logs.map((log) => [
        log.id || "",
        log.action || "",
        log.description || "",
        log.entity_type || "",
        log.created_at || "",
      ]);
      const escapeCsv = (value: unknown) => {
        const text = String(value ?? "");
        // Neutralize spreadsheet formula injection (=, +, -, @, tab/CR prefixes).
        const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
        return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
      };
      const csvContent =
        "data:text/csv;charset=utf-8,\uFEFF" +
        [headers.map(escapeCsv).join(","), ...rows.map((e) => e.map(escapeCsv).join(","))].join("\n");
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", `security_report_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (_err) {
      toast.error(t("securityHub.exportFailed"));
    }
  }, [logs, t]);

  const saveSettings = useCallback(async () => {
    setSaving(true);
    // Server is the source of truth. A local-only copy is kept as a draft cache
    // so the user's edits survive a reload, but it must NOT be reported as a
    // successful save: dirty stays set and the user is told to retry.
    try {
      localStorage.setItem(SECURITY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Draft cache is best-effort only; server save below decides the outcome.
    }
    try {
      const res = await captureRequest(api.put("/security/settings", settings));
      if (res.ok) {
        toast.success(t("securityHub.saveSuccessServer"));
        setDirty(false);
        try {
          initialSettingsRef.current = JSON.stringify(settings);
        } catch {
          initialSettingsRef.current = "";
        }
      } else {
        setDirty(true);
        toast.error(t("securityHub.saveError"));
      }
    } catch (_error) {
      setDirty(true);
      toast.error(t("securityHub.saveError"));
    } finally {
      setSaving(false);
    }
  }, [settings, t]);

  const metrics = useMemo(() => {
    const activeU = users.filter((u) => u.is_active !== false).length;
    const inactiveU = users.filter((u) => u.is_active === false).length;
    const sensitiveL = logs.filter((log) =>
      riskKeywords.test(`${log?.action || ""} ${log?.description || ""}`),
    ).length;
    return {
      activeUsers: activeU,
      inactiveUsers: inactiveU,
      activeSessions: sessions.length || 0,
      sensitiveLogs: sensitiveL,
    };
  }, [users, logs, sessions]);

  const filteredUsers = useMemo(() => {
    if (!searchTerm) return users;
    const term = searchTerm.toLowerCase();
    return users.filter((u) => {
      const name = getUserName(u).toLowerCase();
      const email = (u?.email || "").toLowerCase();
      const role = getRole(u).toLowerCase();
      return name.includes(term) || email.includes(term) || role.includes(term);
    });
  }, [users, searchTerm]);

  const loadSecurityData = useCallback(async ({ background = false } = {}) => {
    if (background) setRefreshing(true);

    const fetchUsers = async () => {
      try {
        setUsersLoading(true);
        const res = await captureRequest(api.get("/users", { params: { limit: 500 } }));
        setUsers(res.ok ? asArray(res.response) : []);
        return res;
      } finally {
        setUsersLoading(false);
      }
    };

    const fetchLogs = async () => {
      try {
        setLogsLoading(true);
        const res = await captureRequest(api.get("/activity-logs", { params: { page: 1, page_size: 30 } }));
        setLogs(res.ok ? asArray(res.response) : []);
        return res;
      } finally {
        setLogsLoading(false);
      }
    };

    const fetchSessions = async () => {
      try {
        setSessionsLoading(true);
        const res = await captureRequest(api.get("/auth/sessions"));
        setSessions(res.ok ? asArray(res.response) : []);
        return res;
      } finally {
        setSessionsLoading(false);
      }
    };

    const fetchSettings = async () => {
      try {
        setSettingsLoading(true);
        const res = await captureRequest(api.get("/security/settings"));
        const serverSettings = res.ok ? res.response?.data : null;
        if (serverSettings && typeof serverSettings === "object") {
          const next = sanitizeSecuritySettings(serverSettings);
          setSettings(next);
          try {
            initialSettingsRef.current = JSON.stringify(next);
          } catch {
            initialSettingsRef.current = "";
          }
          setDirty(false);
        }
        return res;
      } finally {
        setSettingsLoading(false);
      }
    };

    const fetchSuggestions = async () => {
      try {
        setSuggestionsLoading(true);
        const res = await captureRequest(
          api.get("/activity-logs", {
            params: { action: "suggestion", page: 1, page_size: 20 },
          }),
        );
        setSuggestions(res.ok ? asArray(res.response) : []);
        return res;
      } finally {
        setSuggestionsLoading(false);
      }
    };

    try {
      const [usersRes, logsRes, sessionsRes, settingsRes, suggestionsRes] = await Promise.all([
        fetchUsers(),
        fetchLogs(),
        fetchSessions(),
        fetchSettings(),
        fetchSuggestions(),
      ]);

      let lastMessage = "";
      if (!settingsRes.ok) {
        const statusCode = (settingsRes.error as any)?.response?.status;
        lastMessage =
          statusCode === 404
            ? t("securityHub.sync.settingsLocal404")
            : t("securityHub.sync.settingsLocal");
      } else if (!sessionsRes.ok) {
        lastMessage =
          (sessionsRes.error as any)?.response?.status === 404
            ? t("securityHub.sync.sessions404")
            : t("securityHub.sync.sessionsError");
      } else if (!usersRes.ok || !logsRes.ok) {
        lastMessage = t("securityHub.sync.partial");
      } else if (!suggestionsRes.ok) {
        lastMessage = t("securityHub.sync.suggestionsError");
      }

      setSyncStatus({
        settingsSource: settingsRes.ok ? "server" : "local",
        sessionsAvailable: sessionsRes.ok,
        usersAvailable: usersRes.ok,
        logsAvailable: logsRes.ok,
        lastMessage,
      });
    } catch (_error) {
      console.error("Security data load error:", _error);
      toast.error(t("securityHub.loadError"));
    } finally {
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    loadSecurityData();
  }, [loadSecurityData]);

  const addSuggestion = useCallback(
    async (category: string, message: string) => {
      const trimmed = message.trim();
      if (!trimmed) return false;
      try {
        const res = await api.post("/activity-logs/suggestions", {
          category,
          message: trimmed,
        });
        const row = res?.data;
        if (row) {
          setSuggestions((prev) => [row, ...prev].slice(0, 20));
        } else {
          await loadSecurityData({ background: true });
        }
        toast.success(t("securityHub.suggestions.saved"));
        return true;
      } catch (_err) {
        toast.error(t("securityHub.suggestions.saveError"));
        return false;
      }
    },
    [loadSecurityData, t],
  );

  const revokeSession = useCallback(
    async (sid: string) => {
      try {
        await api.delete(`/auth/sessions/${sid}`);
        setSessions((prev) => prev.filter((s) => s.id !== sid));
        toast.success(t("securityHub.sessions.revoked"));
        return true;
      } catch (_err) {
        toast.error(t("securityHub.sessions.revokeFailed"));
        return false;
      }
    },
    [t],
  );

  const loading =
    usersLoading && logsLoading && sessionsLoading && settingsLoading && suggestionsLoading;

  return {
    usersLoading,
    logsLoading,
    sessionsLoading,
    settingsLoading,
    suggestionsLoading,
    refreshing,
    saving,
    dirty,
    users,
    logs,
    sessions,
    suggestions,
    searchTerm,
    setSearchTerm,
    activeTab,
    setActiveTab,
    settings,
    setSettings,
    syncStatus,
    tabs,
    updateSetting,
    exportSecurityReport,
    saveSettings,
    addSuggestion,
    metrics,
    filteredUsers,
    loadSecurityData,
    revokeSession,
    loading,
    getUserName,
    getRole,
  };
}
