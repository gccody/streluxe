import { Monitoring } from "./Monitoring";
import { useEffect, useState } from "react";
import { accountRequest, signOut, viewer } from "../core/account";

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
    {viewer.id === "owner" && <><Members /><Monitoring /></>}
  </>;
}
