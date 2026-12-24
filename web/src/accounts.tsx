import { useState } from "react";
import { api, roleNames, useData, write } from "./api";
import { confirmAction } from "./dialog";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Flow = "login" | "register" | "forgot" | "code" | "invite" | "signup" | "recovery";
const titles: Record<Flow,string> = {
  login:"Staff sign-in", register:"Create account", forgot:"Forgot password?",
  code:"Reset with a code", invite:"Accept invitation", signup:"Confirm your email", recovery:"Reset password",
};

// Email credentials stay in memory and never travel in a URL to the API.
const fragment = new URLSearchParams(window.location.hash.slice(1));
const action = fragment.get("type");
const hash = fragment.get("token_hash");
export const mailAction = hash && (action === "signup" || action === "recovery" || action === "invite") ? action : null;
if (mailAction) window.history.replaceState({}, "", window.location.pathname);

function Password({ label, name, current = false }: {label:string; name:string; current?:boolean}) {
  const [visible,setVisible] = useState(false);
  return <div><label htmlFor={name}>{label}</label><div className="password-field">
    <input id={name} name={name} type={visible ? "text" : "password"} required minLength={current ? 1 : 8} maxLength={1024}
      autoComplete={current ? "current-password" : "new-password"} />
    <button className="link" type="button" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
      aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>
  </div></div>;
}

export function AccountForm({signIn, busy, clear}: {
  signIn:(credentials:{email:string;password:string})=>Promise<void>; busy:boolean; clear:()=>void;
}) {
  const [flow,setFlow] = useState<Flow>(mailAction || "login");
  const [email,setEmail] = useState("");
  const [sending,setSending] = useState(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [method,setMethod] = useState<"link"|"code">("link");
  const waiting = busy || sending;
  const changePassword = ["register","code","invite","recovery"].includes(flow);
  function go(next:Flow, message = "") {
    clear(); setFlow(next); setError(""); setNotice(message);
  }
  async function submit(form: FormData) {
    if (waiting) return;
    const address = email.trim();
    const password = String(form.get("password") || "");
    clear(); setError(""); setNotice("");
    if (changePassword && password !== form.get("repeat")) { setError("Passwords do not match."); return; }
    setSending(true);
    try {
      if (flow === "login") return await signIn({email:address,password});
      if (flow === "register") {
        await api("/auth/signup","",write("POST",{email:address,password}));
        go("login","Check your inbox to confirm your email. An owner must approve your access.");
      } else if (flow === "forgot") {
        await api("/auth/recover","",write("POST",{email:address}));
        go(method === "code" ? "code" : "login","If this email has an account, check your inbox for a reset link and code.");
      } else {
        const data = flow === "code" ? {type:"recovery",email:address,code:form.get("code")} : {type:flow,hash};
        await api("/auth/confirm","",write("POST",{...data,...(changePassword ? {password} : {})}));
        go("login",flow === "signup" ? "Email confirmed. Sign in to check your access." : "Password saved. Sign in with your new password.");
      }
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : "Please try again.";
      if (message.includes("awaiting owner approval")) go("login",message);
      else setError(message);
    } finally { setSending(false); }
  }
  return <>
    <h2>{titles[flow]}</h2>
    {notice && <p role="status" className="notice success">{notice}</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
    {flow === "register" && <p className="muted">Confirm your email to request access from the clinic owner.</p>}
    <form key={flow} onSubmit={event => {event.preventDefault(); void submit(new FormData(event.currentTarget));}}>
      {["login","register","forgot","code"].includes(flow) && <label>Email
        <input type="email" name="email" required maxLength={320} value={email} autoComplete="username" onChange={e => setEmail(e.target.value)} />
      </label>}
      {flow === "forgot" && <div className="cats" role="group" aria-label="Reset method">
        {(["link","code"] as const).map(item => <button key={item} type="button" aria-pressed={method===item}
          className={method===item ? "" : "secondary"} onClick={() => setMethod(item)}>Email {item}</button>)}
      </div>}
      {flow === "code" && <label>Email code<input name="code" autoComplete="one-time-code" required inputMode="numeric" pattern="[0-9]{6,10}" /></label>}
      {flow === "login" && <Password label="Password" name="password" current />}
      {changePassword && <>
        <Password name="password" label="New password" />
        <small className="muted">Use at least 8 characters.</small>
        <Password name="repeat" label="Confirm password" />
      </>}
      <button disabled={waiting}>{waiting ? "Please wait…" : flow === "login" ? "Sign in" : flow === "register" ? "Create account" :
        flow === "forgot" ? "Send reset " + method : flow === "signup" ? "Confirm email" : "Save password"}</button>
      <div className="record-header">
        {flow === "login" ? <>
          <button disabled={waiting} type="button" className="link" onClick={() => go("forgot")}>Forgot password?</button>
          <button disabled={waiting} type="button" className="link" onClick={() => go("register")}>Sign up</button>
        </> : <button disabled={waiting} type="button" className="link" onClick={() => go("login")}>Back to sign in</button>}
        {flow === "forgot" && <button type="button" className="link" disabled={waiting} onClick={() => go("code")}>I have a code</button>}
        {["code","recovery","invite"].includes(flow) && <button type="button" className="link" disabled={waiting} onClick={() => go("forgot")}>Request a new reset</button>}
      </div>
    </form>
  </>;
}

type Applicant = {subject:string;email:string;requestedAt:string};
export function AccessManagement(props:ViewProps) {
  const list = useData<{requests:Applicant[];canInvite:boolean}>("/auth/access",props.token,props.revision);
  const mutation = useSave(props);
  const [missing, setMissing] = useState("");
  function editor(applicant?:Applicant) {
    return <form key={applicant?.subject || "invite"} className="panel auth-fields" onChange={() => props.setDirty(true)}
      onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const grants = form.getAll("grant").map(value => {
          const [branch,role] = String(value).split(":");
          return {branch,role};
        });
        if (!grants.length) { setMissing(applicant?.subject ?? "invite"); return; }
        setMissing("");
        void mutation.save("/auth/access","POST",{
          ...(applicant ? {action:"approve",subject:applicant.subject} : {action:"invite",email:form.get("email")}),
          name:form.get("name"),grants,
        },applicant ? "Access approved." : "Invitation sent.");
      }}>
      <h2>{applicant ? applicant.email : "Invite staff"}</h2>
      {applicant ? <p>Requested {new Date(applicant.requestedAt).toLocaleDateString("en-PH")}</p> :
        <label>Email<input name="email" type="email" required maxLength={320}/></label>}
      <label>Staff name<input name="name" required maxLength={120}/></label>
      {props.session.branches.filter(branch => branch.active).map(branch => <fieldset key={branch.id}>
        <legend>{branch.name}</legend>
        {Object.entries(roleNames).filter(([role]) => role !== "owner").map(([role,label]) =>
          <label key={role} className="check"><input type="checkbox" name="grant" value={branch.id+":"+role} />{label}</label>)}
      </fieldset>)}
      {missing === (applicant?.subject ?? "invite") && <p className="notice error" role="alert">Select at least one branch role.</p>}
      <div className="actions"><button disabled={mutation.busy}>{applicant ? "Approve access" : "Send invitation"}</button>
        {applicant && <button type="button" className="secondary" disabled={mutation.busy} onClick={() => {
          void confirmAction({title:"Decline access for "+applicant.email+"?",action:"Decline request"}).then(agreed => {
            if (agreed) void mutation.save("/auth/access","POST",{action:"decline",subject:applicant.subject},"Request declined.");
          });
        }}>Decline</button>}
      </div>
    </form>;
  }
  return <>
    <RequestMessage loading={!list} error={mutation.error || list?.error} />
    {list?.data && <div className="report-panels">
      <section><h2>Pending requests</h2>{list.data.requests.length ? list.data.requests.map(editor) : <p>No requests awaiting approval.</p>}</section>
      <section>{list.data.canInvite ? editor() : <p className="notice">Configure server email invitations to invite staff.</p>}</section>
    </div>}
  </>;
}
