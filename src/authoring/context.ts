// Shared state between the authoring components and the stage runtime.
import { createContext, useContext } from 'react';
import type { Theme } from '../shared/types';

export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
  theme: Theme;
  /** The video's props after merging and validation (the same object `render` receives). */
  props: Record<string, unknown>;
}
export const VideoContext = createContext<VideoInfo | null>(null);
export const SceneContext = createContext<{ id: string; duration: number } | null>(null);
export const StaggerContext = createContext<{ id: string; at: number | string; step?: number } | null>(null);

export function useVideo(): VideoInfo {
  const video = useContext(VideoContext);
  if (!video) throw new Error('KineLume components must be rendered inside defineVideo().');
  return video;
}

/** Things the engine must move to an exact time before photographing a live plane. */
export const seekers = new Set<{ element: Element; seek: (sceneTime: number) => void }>();

export const liveClock = {
  time: 0,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    liveClock.listeners.add(listener);
    return () => liveClock.listeners.delete(listener);
  },
  read: () => liveClock.time,
};
