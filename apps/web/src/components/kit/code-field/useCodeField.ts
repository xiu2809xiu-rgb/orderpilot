import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { prefersReducedMotion } from "../env";
import { activeCell, nearestCell, sanitizeDigits, typedOver } from "./digits";

export type CodeFieldState = "input" | "verifying" | "error" | "success";

interface Options {
  value: string;
  state: CodeFieldState;
  disabled: boolean;
  focusOnMount: boolean;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}

/** Hands one node to a callback ref or a ref object. */
function assign<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) ref.current = node;
}

/** Where the middle of each drawn cell is on the screen. */
function middlesOf(row: HTMLElement | null): number[] {
  return Array.from(row?.querySelectorAll(".cf-cell") ?? [], (cell) => {
    const { left, right } = cell.getBoundingClientRect();
    return (left + right) / 2;
  });
}

/**
 * What the field does with the one real input under the drawn cells: it keeps
 * digits, tells the parent, follows the caret to find the active cell, and
 * keeps focus where a person left it. It knows no server and keeps no timer:
 * the parent owns every phase.
 */
export function useCodeField({
  value,
  state,
  disabled,
  focusOnMount,
  onChange,
  onComplete,
  inputRef,
}: Options) {
  const input = useRef<HTMLInputElement | null>(null);
  const cells = useRef<HTMLDivElement>(null);
  /** Whether the last press came from a mouse. */
  const withMouse = useRef(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(Math.min(value.length, 5));
  // The unfold runs once, on mount, and never again after a wrong code.
  const [intro, setIntro] = useState(() => !prefersReducedMotion());
  const editable = state === "input" && !disabled;

  const setNode = useCallback(
    (node: HTMLInputElement | null) => {
      input.current = node;
      assign(inputRef, node);
    },
    [inputRef],
  );

  useEffect(() => {
    if (focusOnMount) input.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  // Back to typing after a wrong code or a failed try: put the caret back,
  // unless the person has moved on to something else on the page.
  const previous = useRef(state);
  useEffect(() => {
    const was = previous.current;
    previous.current = state;
    if (state !== "input") setIntro(false);
    if (was === "input" || state !== "input") return;
    const node = input.current;
    const here = document.activeElement;
    if (node && (here === null || here === document.body || here === node)) {
      node.focus({ preventScroll: true });
    }
  }, [state]);

  // A value set from outside (cleared after an error) moves the ring back.
  useEffect(() => {
    setActive((cell) => Math.min(cell, value.length, 5));
  }, [value]);

  const receive = (raw: string, caret: number | null) => {
    const next = sanitizeDigits(raw);
    setActive(activeCell(raw, caret));
    if (next === value) return;
    onChange(next);
    if (next.length === 6) onComplete?.(next);
  };

  const onInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (!editable) return;
    const node = event.currentTarget;
    const caret = node.selectionStart;
    const raw = typedOver(value, node.value, caret);
    receive(raw, caret);
    // React writes the value back and the browser moves the caret to the end:
    // put it after the digit that was typed, so the next one goes beside it.
    if (raw !== node.value && caret !== null) {
      queueMicrotask(() => {
        if (node.isConnected) node.setSelectionRange(caret, caret);
      });
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    if (!editable) return;
    const pasted = sanitizeDigits(event.clipboardData.getData("text"));
    if (pasted) receive(pasted, pasted.length);
  };

  // Arrow keys, Home and End move the caret and fire no input event.
  const followCaret = () => {
    const node = input.current;
    if (node) setActive(activeCell(node.value, node.selectionStart));
  };

  const chooseCell = (event: MouseEvent<HTMLInputElement>) => {
    const cell = nearestCell(
      event.clientX,
      middlesOf(cells.current),
      value.length,
    );
    // A digit is selected whole, so the next one typed takes its place. The
    // empty cell gets the caret alone.
    const hasDigit = cell < value.length;
    event.currentTarget.setSelectionRange(cell, hasDigit ? cell + 1 : cell);
    setActive(cell);
  };

  // The browser puts its caret by its own unseen text, which stands elsewhere
  // than the drawn digits. A mouse press therefore chooses the cell itself, and
  // the ring never sets out for the wrong one.
  const onMouseDown = (event: MouseEvent<HTMLInputElement>) => {
    if (!editable || !withMouse.current || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    chooseCell(event);
  };

  // A finger's press is left to the browser, which opens the keyboard with it.
  // Its caret comes after pointerup and before the click, so the click chooses.
  const onClick = (event: MouseEvent<HTMLInputElement>) => {
    if (editable) chooseCell(event);
  };

  return {
    setNode,
    cells,
    focused,
    active,
    // Digits fill the cells from the left, so this is the one that is empty and next.
    showsCaret: focused && editable && active === value.length,
    intro,
    editable,
    endIntro: () => {
      setIntro(false);
    },
    inputProps: {
      onChange: onInput,
      onPaste,
      onPointerDown: (event: PointerEvent) => {
        withMouse.current = event.pointerType === "mouse";
      },
      onMouseDown,
      onClick,
      onKeyUp: followCaret,
      onSelect: followCaret,
      onFocus: () => {
        setFocused(true);
        followCaret();
      },
      onBlur: () => {
        setFocused(false);
      },
    },
  };
}
