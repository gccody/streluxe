import { PairScreen } from "./PairScreen";
import { installRemote } from "./tv";
import { useState } from "react";
import { renderInto } from "../components/render";
import { AccountError, accountRequest, connect, sessionChanged, type Account } from "../core/account";
import { invalidateFields } from "../core/store";
import { Secret } from "../pages/Account";

const app = document.getElementById("app")!;
const invitation = new URLSearchParams(location.hash.slice(1)).get("invite");
if (invitation) history.replaceState(null, "", location.pathname + location.search);
window.addEventListener("storage", e => {
  if (e.key === "streluxe:session") location.reload();
});

function Access({ failed = false }: { failed?: boolean }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const result = await accountRequest<{ key: string | null }>(invitation ? "accept" : "login",
        { secret: invitation || secret.trim() });
      sessionChanged();
      if (result.key) setKey(result.key);
      else location.reload();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="access">
    <div className="access-card">
      <span className="brand">STRELUXE</span>
      {pairing ? <PairScreen back={() => setPairing(false)} /> : failed ? <>
        <h1>Can’t connect</h1><p>We couldn’t load your account.</p>
        <button className="btn btn--primary" onClick={() => location.reload()}>Try again</button>
      </> : key ? <>
        <h1>You’re in</h1>
        <p>Save this key in a password manager. You’ll need it on other devices and after signing out. It’s shown only once.</p>
        <Secret label="Your sign-in key" value={key} />
        <button className="btn btn--primary" onClick={() => location.replace("/")}>I saved my key</button>
      </> : <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <h1>{invitation ? "You’re invited" : "Sign in"}</h1>
        <p>{invitation ? "Accept this invitation to get your personal sign-in key." :
          "Streluxe is invite only. If you’re new here, open the link from the owner."}</p>
        {!invitation && <label>Sign-in key
          <input type="password" required autoComplete="current-password" value={secret}
            onChange={e => setSecret(e.target.value)} placeholder="Paste your key" />
        </label>}
        {error && <p role="alert">{error}</p>}
        <button className="btn btn--primary" disabled={busy}>{invitation ? "Accept invitation" : "Sign in"}</button>
        {!invitation && <button type="button" className="btn pair-start" disabled={busy} onClick={() => setPairing(true)}>Sign in with your phone</button>}
        {invitation && <a href="/">Use an existing key</a>}
      </form>}
    </div>
  </main>;
}

async function start() {
  if (invitation) {
    installRemote(() => location.replace("/"));
    return renderInto(app, <Access />);
  }
  try {
    const account = await accountRequest<Account>("me");
    await connect(account, invalidateFields);
    await import("./main");
  } catch (e) {
    installRemote(() => history.back());
    renderInto(app, <Access failed={!(e instanceof AccountError && e.status === 401)} />);
  }
}
void start();
