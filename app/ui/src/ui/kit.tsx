// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The small parts every screen is made of.

import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  PencilLine,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Snowflake,
  Trash2,
  X,
} from "lucide-react";
import {
  type ButtonHTMLAttributes,
  Component,
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { explain } from "../api/client";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: "main" | "quiet" | "danger" | "danger-main";
  small?: boolean;
  icon?: boolean;
  busy?: boolean;
};

const LOOKS = { main: "main-act", quiet: "quiet", danger: "danger", "danger-main": "danger main-act" };

export const buttonClass = ({ look, small, icon }: Pick<ButtonProps, "look" | "small" | "icon">) =>
  ["button", look && LOOKS[look], small && "small", icon && "icon"].filter(Boolean).join(" ");

export function Button({ look, small, icon, busy, className, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${buttonClass({ look, small, icon })} ${className ?? ""}`}
    />
  );
}

export function Badge({ warn, children }: { warn?: boolean; children: ReactNode }) {
  return <span className={`badge ${warn ? "warn" : ""}`}>{children}</span>;
}

const STATES: Record<string, [text: string, look: "on" | "off" | "bad" | "", icon: typeof X]> = {
  active: ["Active", "on", ShieldCheck],
  enabled: ["Enabled", "on", ShieldCheck],
  inactive: ["Disabled", "off", ShieldBan],
  disabled: ["Disabled", "off", ShieldBan],
  suspended: ["Suspended", "bad", ShieldBan],
  deprecated: ["Deprecated", "off", ShieldAlert],
  draft: ["Draft", "", PencilLine],
  frozen: ["Frozen", "bad", Snowflake],
  deleted: ["Deleted", "off", Trash2],
};

export function State({ of }: { of?: string | boolean | null }) {
  if (of === null || of === undefined) return null;
  const key = of === true ? "enabled" : of === false ? "disabled" : of;
  const [text, look, Icon] = STATES[key] ?? [key, "", ShieldCheck];
  return (
    <span className={`state ${look}`}>
      <Icon size={16} /> {text}
    </span>
  );
}

export function Tags({ of, strong }: { of?: string | null; strong?: boolean }) {
  const all = (of ?? "").split(",").flatMap(t => t.trim() || []);
  return (
    <span className={`tags ${strong ? "strong" : ""}`}>
      {all.map(t => (
        <Badge key={t}>{t}</Badge>
      ))}
    </span>
  );
}

const AGO: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** `at` in milliseconds, as "2 hours ago". */
export function ago(at: number): string {
  const seconds = (at - Date.now()) / 1000;
  const [unit, size] = AGO.find(([, s]) => Math.abs(seconds) >= s) ?? ["second", 1];
  return Math.abs(seconds) < 45 ? "just now" : relative.format(Math.round(seconds / size), unit);
}

export function Ago({ at }: { at?: number | null }) {
  if (!at) return null;
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {ago(at)}
    </time>
  );
}

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <Button
      look="quiet"
      small
      icon
      aria-label={done ? "Copied" : `Copy ${what}`}
      title={done ? "Copied" : `Copy ${what}`}
      onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true))}
    >
      {done ? <Check size={14} className="ticked" /> : <Copy size={14} />}
    </Button>
  );
}

export function Snippet({ text, what, long }: { text: string; what: string; long?: boolean }) {
  return (
    <pre className="snippet">
      {long ? <span className="long">{text}</span> : text}
      <CopyButton text={text} what={what} />
    </pre>
  );
}

export function Problem({
  error,
  again,
  act = "Try again",
}: {
  error: unknown;
  again?: () => void;
  /** What `again` does. */
  act?: string;
}) {
  if (!error) return null;
  return (
    <div className="note bad" role="alert">
      <CircleAlert size={16} />
      <span className="grow">{explain(error)}</span>
      {again && (
        <Button small onClick={again}>
          {act}
        </Button>
      )}
    </div>
  );
}

/** What fails in here, such as code that can't be loaded, fails alone. */
export class Alone extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <Problem error={this.state.error} again={() => location.reload()} act="Load the page again" />;
  }
}

export function Empty({ title, tight, children }: { title: string; tight?: boolean; children?: ReactNode }) {
  return (
    <div className={`empty ${tight ? "tight" : ""}`}>
      {tight ? <p>{title}</p> : <h2>{title}</h2>}
      {children}
    </div>
  );
}

export function Card({
  title,
  count,
  actions,
  part,
  bare,
  children,
}: {
  title: string;
  /** How many are in it. */
  count?: number | null;
  actions?: ReactNode;
  part?: string;
  /** The content brings its own space. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="card" data-part={part}>
      <header>
        <h2>
          {title} {Boolean(count) && <span className="soft num">{count?.toLocaleString()}</span>}
        </h2>
        {actions}
      </header>
      {bare ? children : <div className="in">{children}</div>}
    </section>
  );
}

export function Field({
  label,
  hint,
  wrong,
  name,
  children,
}: {
  label: string;
  hint?: ReactNode;
  wrong?: string;
  name?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}) {
  const id = useId();
  const about = hint || wrong ? `${id}-about` : undefined;
  return (
    <div className="field" data-field={name}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": about, "aria-invalid": wrong ? true : undefined })}
      {(wrong || hint) && (
        <span id={about} className={wrong ? "wrong" : "hint"}>
          {wrong || hint}
        </span>
      )}
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, ReactNode][];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice" aria-label={label} style={{ margin: 0 }}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </fieldset>
  );
}

export function Dialog({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // To where they type first, not to the cross. A box that opens a list would cover the
      // rest, and so would the keyboard of a phone.
      const first = dialog.querySelector<HTMLElement>(
        ".in :is(input:not([hidden]), select, textarea):enabled",
      );
      const fingers = matchMedia("(pointer: coarse)").matches;
      if (first && first.role !== "combobox" && !fingers) first.focus();
    }
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-labelledby={id}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <Button look="quiet" icon small aria-label="Close" onClick={onClose}>
          <X size={16} />
        </Button>
      </header>
      <div className="in">{children}</div>
    </dialog>
  );
}

/** Asks before something that cannot be undone, or that others notice. */
export function Confirm({
  title,
  act,
  calm,
  onAct,
  onClose,
  children,
}: {
  title: string;
  act: string;
  /** Nothing is lost by it. */
  calm?: boolean;
  onAct: () => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const go = async () => {
    setBusy(true);
    try {
      await onAct();
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Problem error={error} />
      <div className="row end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look={calm ? "main" : "danger-main"} busy={busy} onClick={go}>
          {act}
        </Button>
      </div>
    </Dialog>
  );
}

/** Closes what is open when the person goes elsewhere. */
export function useAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (
        event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)
      )
        close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open, close]);
  return ref;
}

export function Menu({
  label,
  button,
  side = "",
  look = buttonClass({ icon: true }),
  stays,
  children,
}: {
  label: string;
  button: ReactNode;
  side?: string;
  look?: string;
  /** It is open until they go elsewhere, for several choices. */
  stays?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useAway(open, close);
  return (
    <div className="pop" ref={ref}>
      <button
        type="button"
        className={look}
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: a click on one of the buttons in it closes it
        // biome-ignore lint/a11y/useKeyWithClickEvents: the buttons take the keys
        <div className={`menu-list ${side}`} onClick={stays ? undefined : close}>
          {children}
        </div>
      )}
    </div>
  );
}

const Toast = createContext<(text: string, bad?: boolean) => void>(() => {});
/** Says in a corner that something was done, or that it was not. */
export const useToast = () => use(Toast);

export function Toasts({ children }: { children: ReactNode }) {
  const [all, setAll] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  const next = useRef(0);
  const say = useCallback((text: string, bad?: boolean) => {
    const id = next.current++;
    setAll(now => [...now.slice(-2), { id, text, bad }]);
    setTimeout(() => setAll(now => now.filter(t => t.id !== id)), 4000);
  }, []);
  return (
    <Toast value={say}>
      {children}
      <div className="toasts" role="status">
        {all.map(t => (
          <div className={`toast ${t.bad ? "bad" : ""}`} key={t.id}>
            {t.bad ? <CircleAlert size={16} /> : <CircleCheck size={16} />} {t.text}
          </div>
        ))}
      </div>
    </Toast>
  );
}
