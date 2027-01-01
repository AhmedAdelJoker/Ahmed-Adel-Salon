import { useEffect, useRef } from "react";

/**
 * Re-run checkout when the manager-approval dialog saves credentials.
 *
 * The listener is registered once per mount. The latest handler is read
 * through a ref, so a re-render never churns addEventListener/
 * removeEventListener -- the previous effect had no dependency array and
 * re-subscribed on every render, which made the retry behaviour depend on
 * whichever render happened to be current when the event fired.
 */
export function useApprovalRetry(onApprovalSaved: () => void): void {
  const handlerRef = useRef(onApprovalSaved);

  useEffect(() => {
    handlerRef.current = onApprovalSaved;
  }, [onApprovalSaved]);

  useEffect(() => {
    const retry = () => {
      handlerRef.current();
    };
    window.addEventListener("pos:approval-saved", retry);
    return () => window.removeEventListener("pos:approval-saved", retry);
  }, []);
}
