import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Crop } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type LogoCropDialogProps = {
  open: boolean;
  /** Raw picked file; the dialog owns its object URL lifecycle. */
  file: File | null;
  onCancel: () => void;
  onConfirm: (cropped: File) => void;
};

const BOX = 300;
const OUTPUT = 512;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Square logo cropper: drag to reposition, slider to zoom, canvas renders a
 * 512×512 PNG. The confirmed file flows into the existing upload path
 * (`uploadLogoFile`), so validation, versioning and cache seeding are
 * unchanged — this only decides which pixels get uploaded.
 */
export function LogoCropDialog({ open, file, onCancel, onConfirm }: LogoCropDialogProps) {
  const { t: ot } = useTranslation("owner");
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(
    null,
  );

  useEffect(() => {
    if (!open || !file) {
      setSrcUrl(null);
      setNatural(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const url = URL.createObjectURL(file);
    setSrcUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [open, file]);

  const baseScale = natural ? BOX / Math.min(natural.w, natural.h) : 1;
  const scale = baseScale * zoom;
  const maxOffsetX = natural ? Math.max(0, (natural.w * scale - BOX) / 2) : 0;
  const maxOffsetY = natural ? Math.max(0, (natural.h * scale - BOX) / 2) : 0;
  const clampOffset = useCallback(
    (x: number, y: number, maxX: number, maxY: number) => ({
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    }),
    [],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setOffset(
      clampOffset(
        drag.originX + (event.clientX - drag.startX),
        drag.originY + (event.clientY - drag.startY),
        maxOffsetX,
        maxOffsetY,
      ),
    );
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleZoom = (value: number) => {
    const nextZoom = clamp(value, 1, 3);
    setZoom(nextZoom);
    const nextScale = baseScale * nextZoom;
    const nextMaxX = natural ? Math.max(0, (natural.w * nextScale - BOX) / 2) : 0;
    const nextMaxY = natural ? Math.max(0, (natural.h * nextScale - BOX) / 2) : 0;
    setOffset((prev) => clampOffset(prev.x, prev.y, nextMaxX, nextMaxY));
  };

  const handleConfirm = () => {
    const img = imgRef.current;
    if (!img || !natural) return;
    setBusy(true);
    try {
      const srcSize = BOX / scale;
      const sx = clamp(natural.w / 2 - BOX / (2 * scale) - offset.x / scale, 0, natural.w - srcSize);
      const sy = clamp(natural.h / 2 - BOX / (2 * scale) - offset.y / scale, 0, natural.h - srcSize);
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT;
      canvas.height = OUTPUT;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, OUTPUT, OUTPUT);
      canvas.toBlob((blob) => {
        setBusy(false);
        if (!blob) return;
        onConfirm(new File([blob], "shop-logo.png", { type: "image/png" }));
      }, "image/png");
    } catch {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="w-[min(94vw,26rem)] max-w-[26rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Crop size={17} className="text-accent" aria-hidden="true" />
            {ot("settings.logoCropTitle")}
          </DialogTitle>
          <DialogDescription>{ot("settings.logoCropHint")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2">
          <div
            className="relative h-[300px] w-[300px] max-w-full touch-none select-none overflow-hidden rounded-2xl border border-line bg-sunken shadow-elev1"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            role="img"
            aria-label={ot("settings.logoCropTitle")}
          >
            {srcUrl ? (
              <img
                ref={imgRef}
                src={srcUrl}
                alt=""
                draggable={false}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  setNatural({ w: el.naturalWidth, h: el.naturalHeight });
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className="absolute cursor-grab active:cursor-grabbing"
                style={
                  natural
                    ? {
                        width: natural.w * scale,
                        height: natural.h * scale,
                        left: BOX / 2 - (natural.w * scale) / 2 + offset.x,
                        top: BOX / 2 - (natural.h * scale) / 2 + offset.y,
                        maxWidth: "none",
                      }
                    : { display: "none" }
                }
              />
            ) : null}
            {/* Square guide */}
            <div
              className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-inset ring-accent/40"
              aria-hidden="true"
            />
          </div>

          <label className="flex w-full items-center gap-3 text-[13px] font-semibold text-content-secondary">
            <span>{ot("settings.logoCropZoom")}</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => handleZoom(Number(e.target.value))}
              className="h-2 flex-1 cursor-pointer accent-[var(--accent-500)]"
              aria-label={ot("settings.logoCropZoom")}
            />
            <span className="w-10 text-end tabular-nums" dir="ltr">
              {Math.round(zoom * 100)}%
            </span>
          </label>
          {file ? (
            <p className="max-w-full truncate text-xs text-content-tertiary" dir="ltr">
              {file.name} · {(file.size / 1024).toFixed(0)} KB
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy} className="h-11 rounded-xl px-5 text-xs font-bold">
            {ot("settings.logoCropCancel")}
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            loading={busy}
            disabled={!natural}
            className="h-11 rounded-xl px-6 text-xs font-bold shadow-glow"
          >
            <Check size={15} aria-hidden="true" /> {ot("settings.logoCropApply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
