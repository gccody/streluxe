import { Monitoring } from "./Monitoring";
import { useEffect, useState } from "react";
import { accountRequest, signOut, viewer } from "../core/account";
import { activeProfile, profiles, readList, titleKey } from "../core/store";

export function Secret({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="secret">
    <label>{label}
      <input readOnly value={value} onFocus={event => event.target.select()} />
    </label>
    <button className="btn btn--secondary btn--small" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied(true); }
      catch { window.prompt("Copy this value", value); }
    }}>{copied ? "Copied" : "Copy"}</button>
  </div>;
}

interface Member { id: string; name: string; active: number; invite_until: number | null }

function Members() {
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [recipient, setRecipient] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function update(action?: string, member?: Member) {
    if (member && !confirm((action === "revoke" ? "Revoke access for " : "Replace the key or invitation for ") +
      member.name + "? This signs them out everywhere.")) return;
    setBusy(true);
    setError("");
    try {
      if (action) {
        const result = await accountRequest<{ invite: string | null }>(action, { id: member?.id, name });
        setRecipient(member?.name ?? name.trim());
        setLink(result.invite ? location.origin + "/#invite=" + result.invite : "");
        setName("");
      }
      setMembers((await accountRequest<{ members: Member[] }>("members")).members);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void update(); }, []);
  return <section className="members">
    <h2>Members</h2>
    <p className="settings-note">Only you can invite people. Each private link works once and expires in 24 hours.</p>
    <form className="setting" onSubmit={e => { e.preventDefault(); void update("invite"); }}>
      <input aria-label="Member name" placeholder="Member name" required maxLength={40}
        value={name} onChange={e => setName(e.target.value)} />
      <button className="btn btn--primary btn--small" disabled={busy}>Create invite</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {link && <Secret key={link} value={link} label={`Share this link privately with ${recipient}`} />}
    {members.map(m => <div key={m.id} className="setting">
      <div><h3>{m.name}</h3><p>{m.active ? "Active" : !m.invite_until ? "Revoked" :
        m.invite_until * 1000 > Date.now() ? "Invited" : "Expired"}</p></div>
      <button className="text-link" disabled={busy} onClick={() => update("reissue", m)}>New link</button>
      {!!(m.active || m.invite_until) &&
        <button className="text-link" disabled={busy} onClick={() => update("revoke", m)}>Revoke</button>}
    </div>)}
  </section>;
}

export function AccountSettings() {
  if (!viewer) return null;
  return <>
    <section>
      <h2>Account</h2>
      <div className="setting">
        <div><h3>{viewer.name}</h3><p>{viewer.id === "owner" ? "Owner" : "Member"}</p></div>
        <button className="btn btn--secondary btn--small" onClick={signOut}>Sign out</button>
      </div>
    </section>
    <Family/>
    {viewer.id === "owner" && (!viewer.kids || !!viewer.adult) && <><Members /><Monitoring /></>}
  </>;
}


export function Family() {
  const [pin,setPin] = useState("");
  const [child,setChild] = useState(viewer?.kids ?? "");
  const [error,setError] = useState("");
  if (!viewer || (viewer.kids && !viewer.adult)) return null;
  const options = profiles().filter(p=>p.id!==activeProfile().id);
  async function update(kids:string|null) {
    try {
      await accountRequest("family",{kids,pin,allowed:readList().map(t=>titleKey(t.mediaType,t.id))});
      location.reload();
    } catch(e) { setError((e as Error).message); }
  }
  return <details>
    <summary>Parental controls</summary>
    <p className="settings-note">One child profile can play only the titles in a saved copy of your current My List. Apply again to update approved titles. Other profiles require the same parent PIN. Catalog artwork and descriptions remain visible.</p>
    {!options.length ? <p>Add another profile first.</p> : <div className="personal-tools">
      <select aria-label="Child profile" value={child} onChange={e=>setChild(e.target.value)}>
        <option value="">Child profile</option>
        {options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <input type="password" aria-label="Parent PIN" placeholder={viewer.kids?"Current PIN":"New PIN (4–8 digits)"}
        inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={e=>setPin(e.target.value)}/>
      <button className="btn btn--secondary" disabled={!child} onClick={()=>update(child)}>Approve My List ({readList().length})</button>
      {viewer.kids && <button className="text-link" onClick={()=>update(null)}>Disable controls</button>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
