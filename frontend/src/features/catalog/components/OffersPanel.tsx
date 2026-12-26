/** Catalog OffersPanel (moved from ServicesManagement page, no logic changes). */
import { useState } from "react";
import { Archive, Gift, Percent, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCurrency } from "@/lib/core/utils";
import { resolveAssetUrl } from "@/lib/media/assetUrl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableCard } from "@/components/shared/TableCard";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isItemActive } from "@/features/catalog/constants";
import type { OfferRecord } from "@/types/catalog";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

/**
 * An offer past its `end_date`.
 *
 * `is_active` is a switch the owner flips; the date window is a fact about
 * time. `/offers/active` filters on both, but this panel fetched the unfiltered
 * list and reported only the switch — so an offer that expired last month still
 * read "نشط" here and the owner had no way to tell which rows were actually live.
 */
function isExpired(offer: OfferRecord): boolean {
  const end = offer.end_date;
  if (!end) return false;
  const parsed = new Date(`${end}T23:59:59`);
  return Number.isNaN(parsed.getTime()) ? false : parsed < new Date();
}

/**
 * The offer's own image, or the gift glyph when there is none.
 *
 * `image_url` has been on the offer since the schema was written and the upload
 * endpoint writes it, but this panel rendered a hardcoded `Gift` for every row
 * regardless — so an offer the owner had photographed still showed a generic
 * icon. `ProductBundles`, which reads the same column, always showed the image.
 */
function OfferThumbnail({ offer, size = 36 }: { offer: OfferRecord; size?: number }) {
  const [broken, setBroken] = useState(false);
  const src = resolveAssetUrl(offer.image_url);
  const showImage = Boolean(src) && !broken;

  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-success-bg text-success"
      style={{ height: size, width: size }}
    >
      {showImage ? (
        <img
          src={src as string}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <Gift size={size <= 36 ? 16 : 20} aria-hidden="true" />
      )}
    </div>
  );
}

export default function OffersPanel({
  rows,
  onEdit,
  onDelete,
}: {
  rows: OfferRecord[];
  onEdit: (offer: OfferRecord) => void;
  onDelete: (id: number | string, version?: number | null) => void;
}) {
  const { i18n } = useTranslation();
  const { pageRows, page, setPage, total } = usePagedRows(rows, TABLE_PAGE_SIZE);
  return (
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
          <TableCard
            title="باقات العروض الترويجية"
            description="إدارة الحزم التسويقية والخصومات الزمنية لزيادة معدل مبيعات الخدمات."
            count={rows.length}
          >
            {rows.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-center opacity-60">
                <div className="h-14 w-14 rounded-2xl bg-sunken border flex items-center justify-center mb-3 text-content-secondary">
                  <Gift size={22} />
                </div>
                <p className="text-sm font-black text-content">لا توجد عروض</p>
                <p className="text-xs font-bold text-content-secondary mt-1">أنشئ أول عرض ترويجي من زر الإضافة</p>
              </div>
            ) : (
              <>
                <div className="hidden sm:block overflow-x-auto custom-scrollbar">
                  <Table>
                    <TableHeader className="bg-sunken/30">
                      <TableRow className="hover:bg-transparent border-line/40 h-12">
                        <TableHead className="font-black text-content-secondary px-5 text-right text-[10px] tracking-widest whitespace-nowrap">
                          العرض والوصف
                        </TableHead>
                        <TableHead className="font-black text-content-secondary text-right text-[10px] tracking-widest whitespace-nowrap">
                          السعر الجديد
                        </TableHead>
                        <TableHead className="font-black text-content-secondary text-right text-[10px] tracking-widest whitespace-nowrap">
                          الخصم
                        </TableHead>
                        <TableHead className="font-black text-content-secondary text-center text-[10px] tracking-widest whitespace-nowrap">
                          الحالة
                        </TableHead>
                        <TableHead className="font-black text-content-secondary text-left px-5 text-[10px] tracking-widest whitespace-nowrap">
                          إجراءات
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pageRows.map((offer) => (
                        <TableRow key={offer.id} className="border-line/40 hover:bg-sunken/30">
                          <TableCell className="px-5 py-4 max-w-[280px]">
                            <div className="flex items-center gap-3 min-w-0">
                              <OfferThumbnail offer={offer} />
                              <div className="min-w-0">
                                <div
                                  className="font-black text-content text-sm leading-none truncate"
                                  title={(offer.name_ar || offer.name || "") as string}
                                >
                                  {offer.name_ar || offer.name}
                                </div>
                                <div className="text-[11px] font-bold text-content-secondary truncate">
                                  {offer.description_ar || offer.description || "بدون وصف إضافي"}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="text-sm font-black tabular-nums text-success">
                              {formatCurrency(offer.offer_price)}
                              {offer.original_price && (
                                <span className="text-[11px] font-bold text-content-secondary line-through me-2">
                                  {formatCurrency(offer.original_price)}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-full bg-success-bg border border-success-line px-2.5 py-1 text-[11px] font-black tabular-nums text-success">
                              <Percent size={11} />
                              {offer.discount_percentage || 0}%
                            </span>
                          </TableCell>
                          <TableCell className="text-center whitespace-nowrap">
                            {isExpired(offer) ? (
                              <Badge variant="secondary" className="px-3 rounded-full text-[10px] font-black border-warning-line bg-warning text-warning">
                                منتهي الصلاحية
                              </Badge>
                            ) : isItemActive(offer) ? (
                              <Badge variant="success" className="px-3 rounded-full text-[10px] font-black">
                                نشط
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="px-3 rounded-full text-[10px] font-black">
                                معطل
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="px-5 whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => onEdit(offer)}
                                className="h-8 w-8 rounded-xl border bg-raised text-content-secondary hover:text-accent"
                                aria-label="تعديل العرض"
                              >
                                <Pencil size={14} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  onDelete(offer.id as number | string, offer.version ?? null)
                                }
                                className="h-8 w-8 rounded-xl border bg-raised text-content-secondary hover:text-danger"
                                aria-label="أرشفة العرض"
                              >
                                <Archive size={14} />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="grid gap-3 p-4 sm:hidden">
                  {pageRows.map((offer) => (
                    <div key={offer.id} className="rounded-2xl border bg-raised p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <OfferThumbnail offer={offer} size={40} />
                          <div className="min-w-0">
                            <div className="text-sm font-black text-content leading-tight line-clamp-2">
                              {offer.name_ar || offer.name}
                            </div>
                            <div className="text-[11px] font-bold text-content-secondary truncate">
                              {offer.description_ar || offer.description || "بدون وصف"}
                            </div>
                          </div>
                        </div>
                        {isExpired(offer) ? (
                          <Badge variant="secondary" className="shrink-0 text-[10px] border-warning-line bg-warning text-warning">
                            منتهي
                          </Badge>
                        ) : isItemActive(offer) ? (
                          <Badge variant="success" className="shrink-0 text-[10px]">نشط</Badge>
                        ) : (
                          <Badge variant="secondary" className="shrink-0 text-[10px]">معطل</Badge>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black tabular-nums text-success">
                          {formatCurrency(offer.offer_price)}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-success-bg border border-success-line px-2 py-1 text-xs font-black text-success">
                          <Percent size={11} /> {offer.discount_percentage || 0}%
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => onEdit(offer)} className="h-9 rounded-xl px-4 text-xs font-black">
                          <Pencil size={14} className="ms-1" /> تعديل
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onDelete(offer.id as number | string, offer.version ?? null)
                          }
                          className="h-9 w-9 rounded-xl border text-content-secondary"
                          aria-label="أرشفة العرض"
                        >
                          <Archive size={14} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {total > TABLE_PAGE_SIZE && (
                  <div className="border-t border-line px-2 py-1">
                    <Pagination
                      paginator={createPaginationState({
                        page,
                        size: TABLE_PAGE_SIZE,
                        total,
                      })}
                      onPageChange={setPage}
                      showSizeChanger={false}
                      locale={i18n.language.startsWith("ar") ? "ar" : "en"}
                    />
                  </div>
                )}
              </>
            )}
          </TableCard>
        </div>
  );
}
