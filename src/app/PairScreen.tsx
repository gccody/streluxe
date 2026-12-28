import { useEffect, useState } from "react";
import { accountRequest, sessionChanged } from "../core/account";

type Challenge = { code: string; image: string; proof: string };

export function PairScreen({ back }: { back: () => void }) {
  const [pair, setPair] = useState<Challenge>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const fail = (e: Error) => { if (!signal.aborted) setError(e.message); };
    async function poll(proof: string) {
      try {
        const state = await accountRequest<{pending: boolean}>("pair-poll", {proof}, signal);
        if (signal.aborted) return;
        if (state.pending) timer = setTimeout(() => poll(proof), 2500);
        else { sessionChanged(); location.reload(); }
      } catch (e) { fail(e as Error); }
    }
    const device = new URLSearchParams(location.search).get("tv") === "1" ? "Android TV" : "Web browser";
    accountRequest<Challenge>("pair-start", {device}, signal).then(result => {
      if (signal.aborted) return;
      setPair(result);
      timer = setTimeout(() => poll(result.proof), 2500);
    }).catch(fail);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [attempt]);
  return <div className="pair-screen">
    <h1>Sign in with your phone</h1>
    <p>In the Streluxe app, open Settings and choose <strong>Sign in a TV or browser</strong>.</p>
    {error ? <>
      <p role="alert">{error}</p>
      <button className="btn btn--primary" onClick={() => { setError(""); setPair(undefined); setAttempt(n => n+1); }}>Get a new code</button>
    </> : pair ? <>
      <img alt="Scan with the Streluxe app" src={"data:image/png;base64," + pair.image}/>
      <strong className="pair-code">{pair.code.slice(0,5)} {pair.code.slice(5)}</strong>
      <p>Scan or enter this code within three minutes, then confirm on your phone.</p>
    </> : <p role="status">Getting a code…</p>}
    <button autoFocus className="btn" onClick={back}>Use a sign-in key</button>
  </div>;
}
