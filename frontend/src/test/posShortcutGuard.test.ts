import { afterEach, describe, expect, it } from "vitest";
import {
  hasOpenDialog,
  isEditableShortcutTarget,
  shouldIgnorePOSShortcut,
} from "@/features/pos/utils";

/**
 * POS-19 (Likely/Needs Testing): window-level shortcuts used to fire while a
 * dialog was open or while a field had focus. The guard is pure so the
 * decision can be pinned without mounting the whole till.
 */

const appended: HTMLElement[] = [];

function mount(html: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.appendChild(el);
  appended.push(el);
  return el;
}

afterEach(() => {
  appended.splice(0).forEach((el) => el.remove());
});

describe("hasOpenDialog", () => {
  it("is false with no dialog in the document", () => {
    expect(hasOpenDialog(document)).toBe(false);
  });

  it("is true for an open Radix dialog", () => {
    mount('<div role="dialog" data-state="open"></div>');
    expect(hasOpenDialog(document)).toBe(true);
  });

  it("is false for a closed/force-mounted dialog", () => {
    mount('<div role="dialog" data-state="closed"></div>');
    expect(hasOpenDialog(document)).toBe(false);
  });

  it("is true for a native <dialog open>", () => {
    mount("<dialog open></dialog>");
    expect(hasOpenDialog(document)).toBe(true);
  });
});

describe("isEditableShortcutTarget", () => {
  it("recognises typing controls", () => {
    for (const tag of ["input", "textarea", "select"]) {
      expect(isEditableShortcutTarget(mount(`<${tag}></${tag}>`).firstChild)).toBe(
        true,
      );
    }
  });

  it("does not treat buttons, divs or window as typing controls", () => {
    expect(isEditableShortcutTarget(mount("<button></button>").firstChild)).toBe(
      false,
    );
    expect(isEditableShortcutTarget(mount("<div></div>").firstChild)).toBe(false);
    expect(isEditableShortcutTarget(window)).toBe(false);
    expect(isEditableShortcutTarget(null)).toBe(false);
  });
});

describe("shouldIgnorePOSShortcut", () => {
  const event = (key: string, target: EventTarget | null) => ({ key, target });

  it("blocks every shortcut while a dialog is open", () => {
    mount('<div role="dialog" data-state="open"></div>');
    const button = mount("<button></button>").firstChild;
    expect(shouldIgnorePOSShortcut(event("F8", button), document)).toBe(true);
    expect(shouldIgnorePOSShortcut(event("F2", button), document)).toBe(true);
    expect(shouldIgnorePOSShortcut(event("Enter", button), document)).toBe(true);
  });

  it("blocks money keys while typing but keeps focus-moving keys", () => {
    const input = mount("<input />").firstChild;
    expect(shouldIgnorePOSShortcut(event("F8", input), document)).toBe(true);
    expect(shouldIgnorePOSShortcut(event("F9", input), document)).toBe(true);
    expect(shouldIgnorePOSShortcut(event("F2", input), document)).toBe(false);
    expect(shouldIgnorePOSShortcut(event("F3", input), document)).toBe(false);
    expect(shouldIgnorePOSShortcut(event("F4", input), document)).toBe(false);
  });

  it("allows shortcuts on plain page targets", () => {
    const button = mount("<button></button>").firstChild;
    expect(shouldIgnorePOSShortcut(event("F8", button), document)).toBe(false);
  });
});
