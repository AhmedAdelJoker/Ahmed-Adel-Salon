import { useAuth } from "@/context/AuthContext";
import { PageShell } from "@/components/shared/PageShell";
import { EmptyState } from "@/components/shared/EmptyState";
import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  User,
  Users,
  Search,
  Star,
  Plus,
} from "lucide-react";
import { motion } from "framer-motion";
import {
  PageHeader,
} from "@/components/shared/PremiumUI";
import { toast } from "react-hot-toast";
import { getApiErrorMessage } from "@/lib/core/utils";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import api from "@/services/api";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { isManagementLike } from "@/lib/access/roles";

/**
 * My clients — read-only roster with a quick add.
 *
 * What this page is not, and why:
 *
 * - No edit dialog. `PUT /barber/clients/{id}` answers 403 for a barber on
 *   purpose (a customer record is shop-wide, not per-barber), and this route
 *   is `BARBER_ONLY`, so the old edit button never rendered for anyone who
 *   could reach the page: a dead dialog wired to a 403.
 * - No "preferred service / preferred time / birthday" fields. The backend
 *   payload accepts name/phone/email/notes only, so those three were typed,
 *   sent, and silently dropped.
 *
 * Contact details are corrected by management from /customers.
 */
const BarberClients = () => {
  const { user } = useAuth();

  /**
   * `Customer` is a shop-wide record, so writing to one is management-only --
   * `PUT /barber/clients/{id}` answers 403 for a barber, deliberately: one
   * appointment used to be enough to earn permanent write access to the address
   * book every other barber and the cashier read from.
   */
  const canEditClients = isManagementLike(user?.role);

  const [clients, setClients] = useState<any[]>([]);
  const [totalClients, setTotalClients] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  // Debounced copy of the input: the search now runs server-side, so one
  // request fires per pause in typing instead of per keystroke.
  const [query, setQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);

  const PAGE_SIZE = 60;
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    notes: "",
  });

  // How many rows are on screen, mirrored in a ref so the append offset is
  // always current without re-creating the fetcher (and refetching) on
  // every page load.
  const loadedRef = React.useRef(0);

  const fetchClients = useCallback(
    async (append = false) => {
      try {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        const res = await api.get("/barber/clients", {
          params: {
            q: query.trim() || undefined,
            limit: PAGE_SIZE,
            offset: append ? loadedRef.current : 0,
          },
        });
        const rows: any[] = res.data || [];
        setClients((prev) => (append ? [...prev, ...rows] : rows));
        loadedRef.current = append ? loadedRef.current + rows.length : rows.length;
        const total = Number(res.headers?.["x-total-count"] ?? 0);
        if (Number.isFinite(total) && total > 0) setTotalClients(total);
        else if (!append) setTotalClients(rows.length);
      } catch (err) {
        // Console-only used to be the whole story: a failed fetch rendered the
        // same "no clients" empty state as a genuinely empty book.
        toast.error(getApiErrorMessage(err, "تعذر تحميل قائمة العملاء"));
        console.error("Clients fetch error:", err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [query],
  );

  // Debounce the search input into a server query (one request per pause).
  useEffect(() => {
    const id = setTimeout(() => setQuery(searchTerm), 300);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  const resetForm = () => {
    setFormData({ name: "", phone: "", email: "", notes: "" });
  };

  const handleSubmit = async () => {
    // The fields carry a `*` on screen, so an empty save used to post a
    // nameless customer (`"عميل"`) the shop never asked for.
    if (!formData.name.trim()) {
      toast.error("اسم العميل مطلوب");
      return;
    }
    if (!formData.phone.trim()) {
      toast.error("رقم الهاتف مطلوب");
      return;
    }
    try {
      setSaving(true);
      await api.post("/barber/clients", formData);
      setIsModalOpen(false);
      resetForm();
      toast.success("تم إضافة العميل");
      fetchClients();
    } catch (err) {
      // A duplicate phone answers 409 with the conflicting name — show it
      // instead of logging it, or the barber adds the same client twice.
      toast.error(getApiErrorMessage(err, "تعذر إضافة العميل"));
      console.error("Submit error:", err);
    } finally {
      setSaving(false);
    }
  };

  // Search is server-side now (name/phone, per word): the rows on screen are
  // already the matches, accumulated across pages.
  const filteredClients = clients;
  const hasMore = clients.length < totalClients;

  return (
    <div>
      <PageShell contained>
        <PageHeader
          title="عملائي"
          subtitle="إدارة العملاء وتاريخهم وتفضيلاتهم"
          badge="CRM"
          icon={Users}
          className={undefined}
          actions={
            <Button
              className="h-10 rounded-xl px-4"
              onClick={() => {
                resetForm();
                setIsModalOpen(true);
              }}
            >
              <Plus size={14} className="ms-1.5" /> إضافة عميل
            </Button>
          }
        />

        {/* Search */}
        <div className="rounded-2xl border border-line bg-raised p-3 shadow-soft">
          <div className="relative flex-1 max-w-md">
            <Search
              size={14}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-content-secondary/60"
            />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث بالاسم أو الهاتف..."
              className="h-10 w-full pe-9 text-sm"
            />
          </div>
        </div>

        {/* Clients Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {loading ? (
            [...Array(6)].map((_, i) => (
              <div
                key={i}
                className="h-40 rounded-xl bg-raised border border-line animate-pulse"
              />
            ))
          ) : filteredClients.length === 0 ? (
            <EmptyState variant="section" icon={Users} title="لا توجد عملاء" message="ابدأ بإضافة أول عميل" />
          ) : (
            filteredClients.map((client, i) => (
              <motion.div
                key={client.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 10) * 0.03 }}
                className="rounded-xl border border-line bg-raised p-4 shadow-soft hover:shadow-premium transition-all"
              >
                <div className="flex items-start gap-3">
                  <div className="h-12 w-12 rounded-xl bg-accent/10 flex items-center justify-center">
                    <User size={20} className="text-accent" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-black text-content truncate">
                        {client.name}
                      </p>
                      {canEditClients && (
                        // Only reachable for a management-like role, which
                        // this page's route does not admit — kept so the
                        // guard stays documented if the route ever widens.
                        <span className="text-[9px] font-bold text-content-secondary">
                          يُعدَّل من العملاء
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-bold text-content-secondary mt-0.5">
                      {client.phone}
                    </p>
                    <div className="flex items-center gap-2 mt-2">
                      {Number(client.visits) > 0 && (
                        <span className="text-[9px] font-bold text-content-secondary flex items-center gap-1">
                          <Star size={10} /> {client.visits} زيارة
                        </span>
                      )}
                      {Number(client.loyalty_points) > 0 && (
                        <Badge
                          variant="outline"
                          className="h-5 text-[8px] font-black"
                        >
                          {client.loyalty_points} نقطة
                        </Badge>
                      )}
                    </div>
                    {client.notes && (
                      <p className="text-[9px] font-bold text-content-secondary mt-2 line-clamp-1">
                        {client.notes}
                      </p>
                    )}
                  </div>
                </div>
              </motion.div>
            ))
          )}
        </div>

        {/* Load more: the book is paged server-side now, so the rest of the
            roster is one tap away instead of a single thousands-row payload. */}
        {hasMore && !loading && (
          <div className="flex flex-col items-center gap-2 pt-1">
            <Button
              variant="outline"
              className="h-11 rounded-xl px-6 text-xs font-black"
              loading={loadingMore}
              onClick={() => fetchClients(true)}
            >
              عرض المزيد
            </Button>
            <span className="text-[11px] font-bold tabular-nums text-content-secondary">
              {clients.length} من {totalClients} عميل
            </span>
          </div>
        )}

        {/* Add Modal */}
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="max-w-lg rounded-2xl">
            <DialogHeader>
              <DialogTitle>إضافة عميل جديد</DialogTitle>
              <DialogDescription>
                بيانات التواصل الأساسية — تعديل بيانات العميل لاحقًا يتم من صفحة
                العملاء بإدارة المحل
              </DialogDescription>
            </DialogHeader>
            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-content-secondary">
                  الاسم *
                </label>
                <Input
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  className="h-10 rounded-xl"
                  placeholder="اسم العميل"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-content-secondary">
                  الهاتف *
                </label>
                <Input
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData({ ...formData, phone: e.target.value })
                  }
                  className="h-10 rounded-xl"
                  placeholder="010xxxxxxxx"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-content-secondary">
                  الإيميل
                </label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  className="h-10 rounded-xl"
                  placeholder="email@example.com"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-content-secondary">
                  ملاحظات
                </label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  className="h-20 rounded-xl"
                  placeholder="حساسية، تفضيلات خاصة، إلخ..."
                />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setIsModalOpen(false);
                  resetForm();
                }}
              >
                إلغاء
              </Button>
              <Button onClick={handleSubmit} className="h-10 rounded-xl" loading={saving}>
                إضافة
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PageShell>
    </div>
  );
};
export default BarberClients;