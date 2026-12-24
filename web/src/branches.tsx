import { useState } from "react";
import { query, roleNames, stockRoles, useData, type BranchSummary } from "./api";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Membership = { id: string; name: string; roles: string[] };

function BranchForm({ props, branch, close }: { props: ViewProps; branch: BranchSummary | null; close: () => void }) {
  const change = useSave(props);
  return <section className="panel editor" aria-label={branch ? "Edit branch" : "Add branch"}>
    <h2>{branch ? "Edit branch" : "Add branch"}</h2>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const details = { code: form.get("code"), name: form.get("name"), address: form.get("address") };
      void change.save(branch ? `/branches/${branch.id}` : "/branches", branch ? "PUT" : "POST",
        branch ? { ...details, active: form.get("active") === "on" } : details, "Branch saved.", close);
    }}>
      <div className="field-grid">
        <label>Branch code<input name="code" defaultValue={branch?.code} required minLength={2} maxLength={20} pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,19}" /></label>
        <label>Branch name<input name="name" defaultValue={branch?.name} required maxLength={120} /></label>
        <label className="full">Address or details<input name="address" defaultValue={branch?.address} maxLength={240} /></label>
        {branch && <label className="check"><input name="active" type="checkbox" defaultChecked={branch.active} /> Active branch</label>}
      </div>
      <RequestMessage error={change.error} />
      <div className="actions"><button disabled={change.busy}>Save branch</button><button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function Memberships({ props, branch }: { props: ViewProps; branch: BranchSummary }) {
  const list = useData<Membership[]>(`/branches/${branch.id}/memberships`, props.token, props.revision);
  const change = useSave(props);
  return <section className="panel editor">
    <h2>Staff access at {branch.name}</h2>
    <RequestMessage error={list?.error || change.error} loading={!list} />
    {list?.data?.length === 0 && <p>No staff accounts are available for assignment.</p>}
    {list?.data && list.data.length > 0 && <>
      <ul className="membership-list">
        {list.data.map((staff) => <li key={staff.id}><strong>{staff.name}</strong>
          <div className="actions">{staff.roles.length === 0 ? <span className="muted">No branch access</span> : staff.roles.map((role) =>
            <button key={role} type="button" className="secondary" disabled={change.busy}
              onClick={() => void change.save(`/branches/${branch.id}/memberships/${staff.id}/${role}`, "DELETE", undefined, "Branch role removed.")}
              aria-label={`Remove ${roleNames[role]} from ${staff.name}`}>{roleNames[role]} ×</button>)}</div>
        </li>)}
      </ul>
      {branch.active && <form className="field-grid" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void change.save(`/branches/${branch.id}/memberships`, "PUT", { staffId: form.get("staffId"), role: form.get("role") }, "Branch role assigned.");
      }}>
        <label>Staff account<select name="staffId">{list.data.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}</select></label>
        <label>Branch role<select name="role">{Object.entries(roleNames).filter(([role]) => role !== "owner").map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></label>
        <div><button disabled={change.busy}>Assign role</button></div>
      </form>}
    </>}
  </section>;
}

export function Branches(props: ViewProps) {
  const list = useData<BranchSummary[]>("/branches", props.token, props.revision);
  const [editing, setEditing] = useState<BranchSummary | null | undefined>();
  const [members, setMembers] = useState("");
  function close() { props.setDirty(false); setEditing(undefined); }
  const rows = list?.data?.filter((branch) => !props.branchId || branch.id === props.branchId);
  return <>
    {props.session.actor.owner && editing === undefined && <div className="toolbar"><button onClick={() => setEditing(null)}>Add branch</button></div>}
    <RequestMessage error={list?.error} loading={!list} />
    {editing !== undefined && <BranchForm key={editing?.id || "new"} props={props} branch={editing} close={close} />}
    {rows?.length === 0 && <p className="notice">No branches are available to this account.</p>}
    <div className="cards">
      {rows?.map((branch) => {
        const access = props.session.actor.owner || props.session.branches.find((item) => item.id === branch.id)?.roles.some((role) => stockRoles.includes(role));
        return <section className="panel branch-card" key={branch.id}>
          <div className="record-header"><p>{branch.code}</p><span className={branch.active ? "badge" : "badge neutral"}>{branch.active ? "Active" : "Archived"}</span></div>
          <h2>{branch.name}</h2>
          {branch.address && <p className="muted">{branch.address}</p>}
          {access && <dl className="stats"><div><dt>On hand</dt><dd>{branch.onHand ?? 0}</dd></div><div><dt>Open reservations</dt><dd>{branch.openReservations ?? 0}</dd></div></dl>}
          <div className="actions">
            {access && <button className="secondary" onClick={() => props.navigate("/inventory?" + query({ branch: branch.id }))}>Branch stock</button>}
            {props.session.actor.owner && <>
              <button className="secondary" disabled={editing !== undefined} onClick={() => setEditing(branch)}>Edit</button>
              <button className="secondary" onClick={() => setMembers(members === branch.id ? "" : branch.id)}>Staff access</button>
            </>}
          </div>
        </section>;
      })}
    </div>
    {rows?.find(({ id }) => id === members) && <Memberships props={props} branch={rows.find(({ id }) => id === members)!} />}
  </>;
}
