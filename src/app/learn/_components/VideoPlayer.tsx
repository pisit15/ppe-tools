'use client';

import { useEffect, useRef } from 'react';
import type { VideoProvider } from '@/lib/learn/types';

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (element: HTMLElement, options: {
    videoId: string; width: string; height: string; host?: string;
    playerVars: Record<string, number | string>;
    events: { onReady?: () => void; onStateChange?: (event: { data: number }) => void };
  }) => YTPlayer;
};
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<YTNamespace> | null = null;
function youtubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); if (window.YT) resolve(window.YT); };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => { apiPromise = null; reject(new Error('YouTube API blocked')); };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

const PLAYING = 1; const ENDED = 0;
/** How far past the furthest watched point a jump may land before it is pulled back. */
const SLACK = 2.5;

type Props = {
  provider: VideoProvider;
  /** YouTube id, or the URL of an uploaded video. */
  src: string;
  /** Where to resume, in seconds. */
  startAt?: number;
  /** Furthest point already watched. null = no limit (course maker's preview, or a lesson already finished). */
  watchedTo: number | null;
  /** Called about once a second: the furthest point watched so far, and whether the video is playing now. */
  onTick?: (position: number, playing: boolean) => void;
  onDuration?: (seconds: number) => void;
  onEnded?: () => void;
  onBlocked?: () => void;
};

/**
 * Plays a lesson video and keeps the learner from skipping ahead: seeking past the furthest point watched
 * returns to that point. The server applies its own limit to what it accepts, so this is for the viewer's
 * guidance, not the proof.
 */
export default function VideoPlayer({ provider, src, startAt = 0, watchedTo, onTick, onDuration, onEnded, onBlocked }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const furthest = useRef(watchedTo ?? 0);
  const limited = useRef(watchedTo != null);
  const callbacks = useRef({ onTick, onDuration, onEnded, onBlocked });
  useEffect(() => { callbacks.current = { onTick, onDuration, onEnded, onBlocked }; });
  useEffect(() => { limited.current = watchedTo != null; if (watchedTo != null && watchedTo > furthest.current) furthest.current = watchedTo; }, [watchedTo]);

  useEffect(() => {
    if (provider !== 'youtube' || !host.current) return;
    let player: YTPlayer | null = null; let timer: ReturnType<typeof setInterval> | null = null; let cancelled = false;
    // YouTube answers 0 until the video's metadata has loaded, which can be after "ready": keep asking until it is known.
    let lengthKnown = false;
    const reportLength = () => {
      if (lengthKnown || !player || typeof player.getDuration !== 'function') return;
      const length = player.getDuration();
      if (length > 0) { lengthKnown = true; callbacks.current.onDuration?.(Math.round(length)); }
    };
    const mount = document.createElement('div');
    host.current.appendChild(mount);
    youtubeApi().then(YT => {
      if (cancelled) return;
      player = new YT.Player(mount, {
        videoId: src, width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
        playerVars: { rel: 0, playsinline: 1, modestbranding: 1, start: Math.max(0, Math.floor(startAt)) },
        events: {
          onReady: reportLength,
          onStateChange: event => { if (event.data === ENDED) callbacks.current.onEnded?.(); },
        },
      });
      timer = setInterval(() => {
        if (!player || typeof player.getCurrentTime !== 'function') return;
        reportLength();
        const at = player.getCurrentTime(); const playing = player.getPlayerState() === PLAYING;
        if (limited.current && at > furthest.current + SLACK) player.seekTo(furthest.current, true);
        else if (at > furthest.current) furthest.current = at;
        callbacks.current.onTick?.(furthest.current, playing);
      }, 1000);
    }).catch(() => callbacks.current.onBlocked?.());
    return () => { cancelled = true; if (timer) clearInterval(timer); try { player?.destroy(); } catch { /* already gone */ } mount.remove(); };
  }, [provider, src, startAt]);

  useEffect(() => {
    if (provider !== 'storage') return;
    const element = video.current;
    if (!element) return;
    const timer = setInterval(() => callbacks.current.onTick?.(furthest.current, !element.paused && !element.ended), 1000);
    return () => clearInterval(timer);
  }, [provider, src]);

  if (provider === 'youtube') return <div ref={host} className="aspect-video w-full overflow-hidden rounded-xl bg-black [&>iframe]:h-full [&>iframe]:w-full" />;
  return (
    <video
      ref={video} src={src} controls playsInline preload="metadata" controlsList="nodownload" onContextMenu={event => event.preventDefault()}
      className="aspect-video w-full rounded-xl bg-black"
      onLoadedMetadata={event => {
        const element = event.currentTarget;
        if (Number.isFinite(element.duration) && element.duration > 0) callbacks.current.onDuration?.(Math.round(element.duration));
        if (startAt > 0 && startAt < element.duration) element.currentTime = startAt;
      }}
      onTimeUpdate={event => {
        const element = event.currentTarget;
        if (element.seeking) return;
        if (limited.current && element.currentTime > furthest.current + SLACK) element.currentTime = furthest.current;
        else if (element.currentTime > furthest.current) furthest.current = element.currentTime;
      }}
      onSeeking={event => { const element = event.currentTarget; if (limited.current && element.currentTime > furthest.current + SLACK) element.currentTime = furthest.current; }}
      onEnded={() => callbacks.current.onEnded?.()}
    />
  );
}
