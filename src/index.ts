// Public authoring API.
import type { ReactNode } from 'react';
import { themes } from './authoring/theme';
import { checkFormat, exactFps } from './shared/format';
import type { Theme } from './shared/types';

export * from './authoring/components';
export * from './authoring/three';
export { Captions, type CaptionsProps } from './authoring/captions';
export { Sequence } from './authoring/sequence';
export type { AudioEffect, AudioFx, ChainName, Duck, Grade, Speed } from './shared/types';
export { parseCaptions, splitCaptions, type Caption, type CaptionWord } from './shared/captions';
export { defineTheme, themes } from './authoring/theme';
export type { ThemeInput } from './authoring/theme';
export { useVideo } from './authoring/context';
export { curve, ease, evaluate, tween, keys, spin } from './shared/anim';
export type { Anim, EaseName, Easing } from './shared/anim';
export type { Theme, Effects, PresetName, TransitionName, TransitionSpec } from './shared/types';

/** Props a video can be given from outside: plain JSON values. */
export type Props = Record<string, unknown>;

/**
 * The Standard Schema interface (https://standardschema.dev), implemented by zod, valibot, arktype and others. Any
 * such schema can validate a video's props; KineLume itself depends on none of them.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}
export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string; readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> }> };

/** A Standard Schema, or a function that returns the checked props (and throws when they are wrong). */
export type PropsSchema<P> = StandardSchemaV1<unknown, P> | ((props: P) => P);

/** What the props may change besides the content: a vertical variant, a faster cut, another theme. */
export type Calculated = Partial<Pick<VideoDefinition, 'width' | 'height' | 'fps' | 'theme'>>;

export interface VideoDefinition<P extends Props = Props> {
  width: number;
  height: number;
  fps: number;
  theme: Theme;
  /** Default props. Props given with `--props`, a batch row or the Node API are merged over them (shallow). */
  props: P;
  /** Checks the merged props before anything is drawn; problems are reported as `invalid-props` findings. */
  schema?: PropsSchema<P>;
  /** Size, frame rate or theme from the props. Runs after the schema. */
  calculate?: (props: P) => Calculated;
  render: (props: P) => ReactNode;
}

type VideoInput<P extends Props> = Partial<Omit<VideoDefinition<P>, 'render'>> & { render: (props: P) => ReactNode };

export function defineVideo<P extends Props = Props>(video: VideoInput<P>): VideoDefinition<P> {
  const out = { width: 1920, height: 1080, fps: 30, theme: themes.aurora, props: {} as P, ...video };
  checkFormat(out);
  out.fps = exactFps(out.fps);
  if (out.props === null || typeof out.props !== 'object' || Array.isArray(out.props)) throw new Error('props must be an object of default values.');
  return out;
}
