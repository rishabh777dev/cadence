import { describe, expect, it } from "vitest";
import { normalizeAccelerator } from "../../../main/hotkey-utils";
import {
  acceleratorToCombo,
  comboToAccelerator,
  formatAccelerator,
  isValidHotkeyCombo,
} from "./use-hotkey-recorder";

describe("Hotkey validation and normalization", () => {
  describe("isValidHotkeyCombo", () => {
    it("allows dedicated solo keys", () => {
      expect(isValidHotkeyCombo({ modifiers: [], key: "RightAlt" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "RightControl" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: [], key: "RightShift" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: [], key: "F1" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "F9" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "F12" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "F24" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "`" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "Backquote" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: [], key: "CapsLock" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "Insert" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "Pause" })).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: [], key: "ScrollLock" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: [], key: "MouseButton4" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: [], key: "MouseButton5" })).toBe(
        true,
      );
    });

    it("allows multi-modifier chords", () => {
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Alt"], key: null }),
      ).toBe(true);
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Shift"], key: null }),
      ).toBe(true);
      expect(
        isValidHotkeyCombo({ modifiers: ["Alt", "Shift"], key: null }),
      ).toBe(true);
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Super"], key: null }),
      ).toBe(true);
    });

    it("rejects single generic modifiers alone", () => {
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: null })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Alt"], key: null })).toBe(false);
      expect(isValidHotkeyCombo({ modifiers: ["Shift"], key: null })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Super"], key: null })).toBe(
        false,
      );
    });

    it("allows modifier + key combinations", () => {
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "Space" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Alt"], key: "Space" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Super"], key: "Space" })).toBe(
        true,
      );
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Alt"], key: "Space" }),
      ).toBe(true);
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "K" })).toBe(
        true,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "`" })).toBe(
        true,
      );
      expect(
        isValidHotkeyCombo({ modifiers: ["Control"], key: "MouseButton4" }),
      ).toBe(true);
    });

    it("blocks standard single-modifier clipboard shortcuts", () => {
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "C" })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Command"], key: "C" })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "V" })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "X" })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "Z" })).toBe(
        false,
      );
      expect(isValidHotkeyCombo({ modifiers: ["Control"], key: "A" })).toBe(
        false,
      );
      // But multi-modifier versions are allowed
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Shift"], key: "C" }),
      ).toBe(true);
      expect(
        isValidHotkeyCombo({ modifiers: ["Control", "Alt"], key: "C" }),
      ).toBe(true);
    });
  });

  describe("comboToAccelerator", () => {
    it("converts combos correctly", () => {
      expect(comboToAccelerator({ modifiers: [], key: "RightAlt" })).toBe(
        "RightAlt",
      );
      expect(comboToAccelerator({ modifiers: [], key: "F9" })).toBe("F9");
      expect(
        comboToAccelerator({ modifiers: ["Control", "Alt"], key: null }),
      ).toBe("Control+Alt");
      expect(comboToAccelerator({ modifiers: ["Control"], key: "Space" })).toBe(
        "Control+Space",
      );
      expect(
        comboToAccelerator({ modifiers: ["Control", "Alt"], key: "Space" }),
      ).toBe("Control+Alt+Space");
    });
  });

  describe("acceleratorToCombo and formatAccelerator", () => {
    it("round-trips combinations", () => {
      const combo = acceleratorToCombo("Control+Alt+Space");
      expect(combo.modifiers).toContain("Control");
      expect(combo.modifiers).toContain("Alt");
      expect(combo.key).toBe("Space");

      const rightAltCombo = acceleratorToCombo("RightAlt");
      expect(rightAltCombo.key).toBe("RightAlt");
      expect(rightAltCombo.modifiers).toHaveLength(0);
    });

    it("formats accelerator for display", () => {
      expect(formatAccelerator("RightAlt")).toBe("Right Alt");
      expect(formatAccelerator("F9")).toBe("F9");
    });
  });

  describe("normalizeAccelerator", () => {
    it("normalizes keys and modifiers properly", () => {
      expect(normalizeAccelerator("ctrl+alt+space")).toBe("Control+Alt+Space");
      expect(normalizeAccelerator("win+space")).toBe("Super+Space");
      expect(normalizeAccelerator("rightalt")).toBe("RightAlt");
      expect(normalizeAccelerator("capslock")).toBe("CapsLock");
      expect(normalizeAccelerator("f9")).toBe("F9");
      expect(normalizeAccelerator("backquote")).toBe("`");
    });
  });
});
