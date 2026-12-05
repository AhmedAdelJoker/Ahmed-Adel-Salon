import { useEffect, useState } from "react";
import { api } from "@/services/api";

function safeHref(source: string): string | null {
  try {
    const url = new URL(source, window.location.href);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    if (url.protocol === "file:" && /^\/(?![\\/])/.test(source)) return source;
    return null;
  } catch {
    return null;
  }
}

function receiptEndpoint(source: string): string | null {
  try {
    const path = new URL(source, window.location.href).pathname;
    const match = path.match(/^\/uploads\/expenses\/([^/]+)$/);
    return match ? `/expenses/receipts/${encodeURIComponent(decodeURIComponent(match[1]))}` : null;
  } catch {
    return null;
  }
}

export function useExpenseReceipt(source: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ href: string | null; loading: boolean; error: boolean }>({
    href: null,
    loading: Boolean(source),
    error: false,
  });

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!source) {
      setState({ href: null, loading: false, error: false });
      return;
    }

    const endpoint = receiptEndpoint(source);
    if (!endpoint) {
      const href = safeHref(source);
      setState({ href, loading: false, error: !href });
      return;
    }

    setState({ href: null, loading: true, error: false });
    api.get(endpoint, { responseType: "blob" })
      .then((response) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(response.data as Blob);
        setState({ href: objectUrl, loading: false, error: false });
      })
      .catch(() => {
        if (active) setState({ href: null, loading: false, error: true });
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source, attempt]);

  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
