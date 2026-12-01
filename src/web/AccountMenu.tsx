import { useEffect, useId, useRef, useState } from "react";

export function AccountMenu({ label, disabled, onAccount, onLogout }: {
  label: string;
  disabled: boolean;
  onAccount: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return <div className="manage-actions account-menu" ref={root}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
    <button type="button" className="account-trigger" ref={trigger}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      {label}<span className="account-chevron" aria-hidden="true"/>
    </button>
    <div className="account-dropdown" id={id} hidden={!open}>
      <button type="button" onClick={() => { setOpen(false); onAccount(); trigger.current?.focus(); }}>账号</button>
      <button type="button" disabled={disabled} onClick={() => { setOpen(false); onLogout(); trigger.current?.focus(); }}>退出</button>
    </div>
  </div>;
}
