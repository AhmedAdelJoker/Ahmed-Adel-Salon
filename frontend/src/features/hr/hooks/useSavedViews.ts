import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createHrSavedView,
  deleteHrSavedView,
  HR_SAVED_VIEWS_KIND,
  listHrSavedViews,
  updateHrSavedView,
} from "@/features/hr/api/savedViews";
import type { SavedView } from "@/features/hr/types";

/**
 * Named roster filter sets: server-backed per user, localStorage as the
 * offline mirror.
 *
 * The server (`/saved-views`, kind `hr_roster`) is the source of truth when
 * it answers — views follow the manager across devices. When it doesn't
 * (offline salon floor, server down), the last mirrored list in
 * `localStorage` takes over and saves/deletes stay local until the server
 * is reachable again. The payload shape is identical either way, so a view
 * saved offline merges back by name on the next successful save.
 */
const STORAGE_KEY = "hr.savedViews.v1";
const MAX_VIEWS = 20;

function readLocalViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is SavedView =>
        !!v &&
        typeof v === "object" &&
        typeof (v as SavedView).id === "string" &&
        typeof (v as SavedView).name === "string",
    );
  } catch {
    return [];
  }
}

function writeLocalViews(views: SavedView[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(views));
  } catch {
    // Storage denied/full: the menu still works for this session.
  }
}

type Snapshot = Omit<SavedView, "id" | "name">;

export function useSavedViews() {
  const queryClient = useQueryClient();
  const [localViews, setLocalViews] = useState<SavedView[]>(readLocalViews);

  const query = useQuery({
    queryKey: ["saved-views", HR_SAVED_VIEWS_KIND],
    queryFn: listHrSavedViews,
    retry: false,
  });
  const serverMode = query.isSuccess;
  const views = serverMode ? (query.data ?? []) : localViews;

  // Mirror the server list locally so an offline reload still has it.
  useEffect(() => {
    if (serverMode) writeLocalViews(query.data ?? []);
  }, [serverMode, query.data]);

  const saveView = useCallback(
    async (name: string, snapshot: Snapshot): Promise<SavedView> => {
      const trimmed = name.trim();
      if (serverMode) {
        try {
          const existing = (query.data ?? []).find((v) => v.name === trimmed);
          const saved = existing
            ? await updateHrSavedView(existing.id, snapshot)
            : await createHrSavedView(trimmed, snapshot);
          await queryClient.invalidateQueries({
            queryKey: ["saved-views", HR_SAVED_VIEWS_KIND],
          });
          return saved;
        } catch {
          // Server unreachable mid-session: fall through to the local list
          // rather than losing the view the owner just named.
        }
      }
      const view: SavedView = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: trimmed,
        q: snapshot.q,
        status: snapshot.status,
        jobTitle: snapshot.jobTitle,
        view: snapshot.view,
        department: snapshot.department ?? "",
        contractSoonOnly: snapshot.contractSoonOnly ?? false,
        documentState: snapshot.documentState ?? "",
      };
      setLocalViews((prev) => {
        const next = [view, ...prev].slice(0, MAX_VIEWS);
        writeLocalViews(next);
        return next;
      });
      return view;
    },
    [serverMode, query.data, queryClient],
  );

  const deleteView = useCallback(
    async (id: string) => {
      if (serverMode) {
        try {
          await deleteHrSavedView(id);
          await queryClient.invalidateQueries({
            queryKey: ["saved-views", HR_SAVED_VIEWS_KIND],
          });
          return;
        } catch {
          // Fall through to the local list below.
        }
      }
      setLocalViews((prev) => {
        const next = prev.filter((v) => v.id !== id);
        writeLocalViews(next);
        return next;
      });
    },
    [serverMode, queryClient],
  );

  return { views, saveView, deleteView };
}

export type { SavedView };
