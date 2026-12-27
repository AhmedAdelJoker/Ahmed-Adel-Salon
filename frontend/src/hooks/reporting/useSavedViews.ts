import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";

import type { SavedViewRow, SavedViewsApi } from "@/services/savedViewsService";
import { getApiErrorMessage } from "@/lib/core/utils";

/**
 * Saved views for any report surface.
 *
 * One hook over the shared `SavedViewsApi`. Pages without a storage key get
 * plain server CRUD (list on mount, create-or-update by name is the caller's
 * choice through `saveView`, delete on request). Pages that pass a
 * `storageKey` also get the offline mirror used by the financial page:
 * the server list is mirrored locally and takes over when it cannot be
 * reached, and a save that fails mid-session lands in the local list instead
 * of being lost.
 *
 * The hook owns no vocabulary: titles, toasts and payload shapes stay in the
 * caller's wrapper.
 */
export interface UseSavedViewsOptions<P> {
  api: SavedViewsApi<P>;
  queryKey: readonly unknown[];
  /** Mirror the server list here and fall back to it when offline. */
  storageKey?: string;
  /** Cap for the local mirror list (server rows are not capped). */
  maxViews?: number;
  /** React Query knobs where callers legitimately differ. */
  retry?: boolean;
  staleTime?: number;
  /** Toast a failed create/delete (operational) or leave it to the caller (financial). */
  toastSaveError?: boolean;
  messages: {
    saved: string;
    deleted: string;
    saveError: string;
    deleteError?: string;
  };
}

export interface UseSavedViewsResult<P> {
  views: SavedViewRow<P>[];
  loading: boolean;
  error: boolean;
  saving: boolean;
  saveView: (name: string, payload: P) => Promise<unknown> | void;
  deleteView: (id: string) => Promise<void>;
}

function readLocalViews<P>(storageKey: string): SavedViewRow<P>[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (v): v is { id: string; name: string; payload?: unknown } =>
          !!v &&
          typeof v === "object" &&
          typeof (v as { id?: unknown }).id === "string" &&
          typeof (v as { name?: unknown }).name === "string",
      )
      .map((v) => ({
        id: v.id,
        name: v.name,
        // Rows mirrored before the payload envelope existed stored the view
        // fields flat - read the whole row as the payload for those.
        payload:
          v.payload && typeof v.payload === "object"
            ? (v.payload as P)
            : (v as unknown as P),
      }));
  } catch {
    return [];
  }
}

function writeLocalViews<P>(storageKey: string, views: SavedViewRow<P>[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(views));
  } catch {
    // Storage denied/full: the menu still works for this session.
  }
}

export function useSavedViews<P>({
  api: savedViewsApi,
  queryKey,
  storageKey,
  maxViews = 20,
  retry,
  staleTime,
  toastSaveError = false,
  messages,
}: UseSavedViewsOptions<P>): UseSavedViewsResult<P> {
  const queryClient = useQueryClient();
  const [localViews, setLocalViews] = useState<SavedViewRow<P>[]>(() =>
    storageKey ? readLocalViews<P>(storageKey) : [],
  );
  const [savingLocal, setSavingLocal] = useState(false);

  const query = useQuery<SavedViewRow<P>[]>({
    queryKey,
    queryFn: () => savedViewsApi.list(),
    ...(retry !== undefined ? { retry } : {}),
    ...(staleTime !== undefined ? { staleTime } : {}),
  });
  const serverMode = query.isSuccess;
  const views = storageKey && !serverMode ? localViews : (query.data ?? []);

  // Mirror the server list locally so an offline reload still has it.
  useEffect(() => {
    if (storageKey && serverMode) writeLocalViews(storageKey, query.data ?? []);
  }, [storageKey, serverMode, query.data]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const createMutation = useMutation({
    mutationFn: ({ name, payload }: { name: string; payload: P }) =>
      savedViewsApi.create(name, payload),
    onSuccess: () => {
      toast.success(messages.saved);
      invalidate();
    },
    onError: () => {
      if (toastSaveError) toast.error(messages.saveError);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: P }) =>
      savedViewsApi.update(id, payload),
    onSuccess: () => {
      toast.success(messages.saved);
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => savedViewsApi.remove(id),
    onSuccess: () => {
      toast.success(messages.deleted);
      invalidate();
    },
    onError: () => {
      if (toastSaveError) toast.error(messages.saveError);
    },
  });

  const saveLocal = useCallback(
    (name: string, payload: P) => {
      if (!storageKey) return;
      const view: SavedViewRow<P> = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        payload,
      };
      setLocalViews((prev) => {
        const next = [view, ...prev.filter((v) => v.name !== name)].slice(0, maxViews);
        writeLocalViews(storageKey, next);
        return next;
      });
      toast.success(messages.saved);
    },
    [maxViews, messages.saved, storageKey],
  );

  const saveView = useCallback(
    (name: string, payload: P): Promise<unknown> | void => {
      if (!storageKey) {
        // Plain server CRUD: the caller's name goes to the server as-is.
        return createMutation.mutateAsync({ name, payload });
      }
      const trimmed = name.trim();
      if (!trimmed) return;
      if (serverMode) {
        const existing = (query.data ?? []).find((v) => v.name === trimmed);
        // Fire-and-forget with local fallback: a mid-session server drop
        // must not lose the view the owner just named.
        const attempt = existing
          ? updateMutation.mutateAsync({ id: existing.id, payload })
          : createMutation.mutateAsync({ name: trimmed, payload });
        setSavingLocal(true);
        attempt
          .catch(() => saveLocal(trimmed, payload))
          .finally(() => setSavingLocal(false));
        return;
      }
      saveLocal(trimmed, payload);
    },
    [storageKey, serverMode, query.data, createMutation, updateMutation, saveLocal],
  );

  const deleteView = useCallback(
    async (id: string) => {
      if (storageKey && serverMode && !id.startsWith("local-")) {
        try {
          await savedViewsApi.remove(id);
          toast.success(messages.deleted);
          invalidate();
          return;
        } catch (err) {
          // Fall through to the local list rather than failing silently.
          toast.error(getApiErrorMessage(err, messages.deleteError ?? messages.saveError));
          return;
        }
      }
      if (!storageKey) {
        await deleteMutation.mutateAsync(id);
        return;
      }
      setLocalViews((prev) => {
        const next = prev.filter((v) => v.id !== id);
        if (storageKey) writeLocalViews(storageKey, next);
        return next;
      });
      toast.success(messages.deleted);
    },
    [storageKey, serverMode, savedViewsApi, invalidate, deleteMutation, messages.deleted, messages.deleteError, messages.saveError],
  );

  return {
    views,
    loading: query.isLoading,
    error: query.isError,
    saving: createMutation.isPending || updateMutation.isPending || savingLocal,
    saveView,
    deleteView,
  };
}
