import { useEffect, useRef, useState } from "react";

type Question = { title: string; detail?: string; action: string; cancel?: string };
type Pending = Question & { answer: (agreed: boolean) => void };
let show: ((pending: Pending) => void) | undefined;

// Asks before something is lost or cannot be taken back. Resolves false on Cancel, Escape or when no screen is open.
export function confirmAction(question: Question) {
  return new Promise<boolean>((answer) => { if (show) show({ ...question, answer }); else answer(false); });
}

export function ConfirmDialog() {
  const [pending, setPending] = useState<Pending>();
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    show = (next) => setPending((current) => { current?.answer(false); return next; });
    return () => { show = undefined; };
  }, []);
  useEffect(() => { if (pending) element.current?.showModal(); }, [pending]);
  if (!pending) return null;
  function close(agreed: boolean) {
    // Closing first returns focus to the control that opened the dialog.
    element.current?.close();
    setPending(undefined);
    pending!.answer(agreed);
  }
  return <dialog ref={element} className="confirm" aria-labelledby="confirm-title" onCancel={(event) => { event.preventDefault(); close(false); }}>
    <h2 id="confirm-title">{pending.title}</h2>
    {pending.detail && <p>{pending.detail}</p>}
    <div className="actions">
      <button type="button" className="secondary" onClick={() => close(false)}>{pending.cancel ?? "Cancel"}</button>
      <button type="button" onClick={() => close(true)}>{pending.action}</button>
    </div>
  </dialog>;
}
