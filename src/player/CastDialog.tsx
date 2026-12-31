import { useEffect, useRef, useState } from "react";
import { accountRequest } from "../core/account";
import { captionURL, type CastCaptions, googleCast, receiverURL, type AirVideo, type Ticket } from "./cast";
import { clock } from "./progress";

interface Props {
  stream: number;
  captions?: CastCaptions;
  type: string;
  title: string;
  at: number;
  duration: number;
  airPlay: boolean;
  skip(at: number, duration: number): { label: string; to: number } | null;
  onConnect(): void;
  onProgress(position: number, duration: number): void;
  onClose(position: number, finished: boolean): void;
}

type Google = Awaited<ReturnType<typeof googleCast>>;

export function CastDialog({ stream, captions, type, title, at, duration, airPlay, skip, onConnect, onProgress, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<AirVideo>(null);
  const active = useRef<AbortController | null>(null);
  const [google, setGoogle] = useState<Google | null>(null);
  const [airURL, setAirURL] = useState("");
  const [receiver, setReceiver] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [position, setPosition] = useState(at);
  const [length, setLength] = useState(duration);
  const finished = useRef(false);
  const controlFailed = () => setError("The TV didn’t respond. Try again or stop casting.");

  useEffect(() => {
    dialog.current!.showModal();
    return () => active.current?.abort();
  }, []);

  async function connect(air: boolean) {
    if (pending || receiver) return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    const { signal } = controller;
    setError("");
    setPending(air ? "Preparing AirPlay…" : "Connecting to Google Cast…");
    const ticket = async () => {
      const link = await accountRequest<Ticket>("cast", { stream }, signal);
      signal.throwIfAborted();
      signal.addEventListener("abort", () => {
        void accountRequest("cast", { stream: null }).catch(() => {});
      }, { once: true });
      return receiverURL(link, location.origin);
    };
    try {
      if (air) setAirURL(await ticket());
      else {
        const cast = await googleCast(ticket, type, at, signal, captions);
        setGoogle(cast);
        setReceiver(cast.name);
        onConnect();
      }
    } catch {
      if (signal.aborted) return;
      controller.abort();
      setError(air ? "Couldn’t prepare this video for AirPlay." :
        "Couldn’t connect. Use Chrome with a nearby Cast device and try again.");
    } finally {
      if (controller === active.current) setPending("");
    }
  }

  useEffect(() => {
    const target = video.current;
    if (!target || !airURL) return;
    function routeChanged() {
      if (!target!.webkitCurrentPlaybackTargetIsWireless) {
        dialog.current?.close();
        return;
      }
      onConnect();
      setReceiver("AirPlay");
      void target!.play().catch(() => setPaused(true));
    }
    target.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", routeChanged);
    return () => {
      target.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", routeChanged);
      target.pause();
      target.removeAttribute("src");
      target.load();
    };
  }, [airURL, onConnect]);

  // Neither the default Cast receiver nor the AirPlay picker gets an account
  // session. Keep the profile's watch position up to date here on the sender.
  useEffect(() => {
    if (!receiver) return;
    let last = at;
    let saved = at;
    let updated = Date.now();
    let len = duration;
    let deadline = Date.now() + 12000;
    function update() {
      const media = google?.media();
      const target = video.current;
      if (!media && !target) {
        if (Date.now() > deadline) dialog.current?.close();
        return;
      }
      deadline = Date.now() + 2000;
      const total = media ? media.media?.duration : target!.duration;
      if (total && Number.isFinite(total)) len = total;
      const end = media ? media.idleReason === "FINISHED" : target!.ended;
      const time = media ? media.getEstimatedTime() : target!.currentTime;
      if (Number.isFinite(time) && (end || media?.playerState !== "IDLE")) last = end ? len : time;
      setPosition(last);
      setLength(len);
      setPaused(media ? media.playerState === "PAUSED" : target!.paused);
      if (Date.now() - updated >= 5000 || end) {
        save();
        updated = Date.now();
      }
      if (end || media?.playerState === "IDLE") {
        finished.current = !!end;
        dialog.current?.close();
      }
    }
    function save() {
      if (last === saved) return;
      saved = last;
      onProgress(last, len);
    }
    const timer = window.setInterval(update, 750);
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [receiver, at, duration, google, onProgress]);

  function toggle() {
    const media = google?.media();
    const target = video.current;
    if (media) media[paused ? "play" : "pause"](null, () => {}, controlFailed);
    else if (target) {
      if (target.paused) void target.play().catch(controlFailed);
      else target.pause();
    }
  }

  function seek(by: number) {
    const time = Math.min(length || Infinity, Math.max(0, position + by));
    const media = google?.media();
    if (google && media) google.seek(media, time, controlFailed);
    else if (video.current) video.current.currentTime = time;
  }

  const point = receiver && skip(position, length);
  return (
    <dialog ref={dialog} className="popup cast-dialog" aria-labelledby="cast-title"
      onClose={() => onClose(position, finished.current)}>
      <h2 id="cast-title">{receiver ? "Playing on " + receiver : "Play on TV"}</h2>
      <p>{title}</p>
      {airURL && (
        <video ref={video} playsInline src={airURL} preload="metadata" aria-hidden="true"
          onLoadedMetadata={e => { e.currentTarget.currentTime = at; }}
          onError={() => {
            if (receiver) dialog.current?.close();
            else {
              active.current?.abort();
              setAirURL("");
              setError("Safari couldn’t open this source. Choose another in Speed and source.");
            }
          }}>
          {captions?.tracks.map((track, i) => (
            <track key={track.file} kind="subtitles" srcLang={track.language} label={track.label}
              src={captionURL(airURL, track)} default={i === captions.selected} />
          ))}
        </video>
      )}
      {receiver ? (
        <>
          <p>{clock(position)} / {clock(length)}</p>
          {point && <button className="btn btn--primary" data-do="cast-skip"
            onClick={() => seek(point.to - position)}>{point.label}</button>}
          <div className="actions">
            <button className="btn btn--secondary" data-do="cast-back" onClick={() => seek(-10)}>−10 s</button>
            <button className="btn btn--primary" data-do="cast-toggle" data-paused={paused} onClick={toggle}>
              {paused ? "Play" : "Pause"}
            </button>
            <button className="btn btn--secondary" data-do="cast-forward" onClick={() => seek(10)}>+10 s</button>
          </div>
        </>
      ) : airURL ? (
        <button className="btn btn--primary" data-do="airplay-picker" onClick={() =>
          video.current?.webkitShowPlaybackTargetPicker?.()}>Choose AirPlay device</button>
      ) : (
        <>
          <p>Share a temporary video link with a nearby receiver. Google Cast loads Google’s sender software.</p>
          <div className="actions">
            {airPlay && <button className="btn btn--primary" data-do="airplay" disabled={!!pending}
              onClick={() => void connect(true)}>AirPlay</button>}
            <button className="btn btn--secondary" data-do="chromecast" disabled={!!pending}
              onClick={() => void connect(false)}>Google Cast</button>
          </div>
        </>
      )}
      {pending && <p role="status">{pending}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="btn btn--secondary" data-do="stop-cast" onClick={() => dialog.current?.close()}>
        {receiver ? "Stop casting" : "Cancel"}
      </button>
    </dialog>
  );
}
