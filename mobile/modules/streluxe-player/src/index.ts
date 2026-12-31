import { requireNativeModule, requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import type { StyleProp, ViewStyle } from "react-native";

/** Only ever sent to that host. */
export interface PlayerCookie {
  name: string;
  value: string;
  host: string;
  secure: boolean;
}

/** One attempt at playing something. */
export interface Source {
  /** Repeated in every event, to tell late ones apart. */
  id: number;
  uri: string;
  cookie: PlayerCookie | null;
  startAt: number;
  speed: number;
  /** For the lock screen and media controls. */
  title: string;
  subtitle: string;
  artwork: string | null;
}

export type TrackType = "video" | "audio" | "sub";

/** A track as mpv describes it. */
export interface NativeTrack {
  id: number;
  type: TrackType;
  selected?: boolean;
  title?: string;
  lang?: string;
  codec?: string;
  forced?: boolean;
  image?: boolean;
  albumart?: boolean;
  "demux-w"?: number;
  "demux-h"?: number;
  "demux-channel-count"?: number;
  "hls-bitrate"?: number;
  /** The versions of the stream it is part of. */
  "program-ids"?: number[];
}

type Event<T> = (event: { nativeEvent: T }) => void;
export interface ReadyEvent {
  id: number;
  duration: number;
  position: number;
  width: number;
  height: number;
  /** Empty when mpv can't tell, like the two below it. */
  container: string;
  videoCodec: string;
  audioCodec: string;
  /** The hardware decoder in use, or "no". */
  decoder: string;
  /** JSON, see NativeTrack. */
  tracks: string;
}
export interface StatusEvent {
  id: number;
  paused: boolean;
  buffering: boolean;
  ended: boolean;
  width: number;
  height: number;
}
export interface ProgressEvent {
  id: number;
  position: number;
  duration: number;
  buffered: number;
}

export interface PlayerRef {
  load(source: Source): Promise<void>;
  stop(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setSpeed(speed: number): Promise<void>;
  /** 0 turns that kind of track off. */
  selectTrack(type: TrackType, id: number): Promise<void>;
  addSubtitle(attempt: number, path: string, label: string, language: string): Promise<void>;
  setSubtitleScale(scale: number): Promise<void>;
  /** Fill the screen and lose the edges, instead of showing the whole picture. */
  setFill(fill: boolean): Promise<void>;
  /** False when the system refuses. */
  enterPictureInPicture(): Promise<boolean>;
}

export interface PlayerViewProps {
  ref?: Ref<PlayerRef>;
  style?: StyleProp<ViewStyle>;
  onReady?: Event<ReadyEvent>;
  onProgress?: Event<ProgressEvent>;
  onStatus?: Event<StatusEvent>;
  onTracks?: Event<{ id: number; tracks: string }>;
  onEnd?: Event<{ id: number; position: number; duration: number }>;
  onFail?: Event<{ id: number; message: string }>;
  onPictureInPicture?: Event<{ active: boolean }>;
  onRemote?: Event<{ action: string }>;
}

const module = requireNativeModule<{ supportsPictureInPicture(): boolean }>("StreluxePlayer");

export const supportsPictureInPicture = (): boolean => module.supportsPictureInPicture();
export const PlayerView = requireNativeView<PlayerViewProps>("StreluxePlayer") as ComponentType<PlayerViewProps>;
