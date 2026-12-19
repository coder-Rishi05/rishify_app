import { z } from 'zod';

const AnimationSpecSchema = z.object({
  row: z.number().int().min(0).max(16),
  frames: z.number().int().min(1).max(16),
  fps: z.number().min(1).max(30),
  loop: z.boolean(),
});

export const CompanionManifestSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(40),
  author: z.string().max(80).optional(),
  license: z.string().max(40).optional(),
  frameWidth: z.number().int().min(8).max(128),
  frameHeight: z.number().int().min(8).max(128),
  fps: z.number().min(1).max(30),
  animations: z.record(z.string(), AnimationSpecSchema),
});

export type CompanionManifest = z.infer<typeof CompanionManifestSchema>;
export type CompanionEmotion =
  | 'idle'
  | 'typing'
  | 'success'
  | 'error'
  | 'talk'
  | 'listening'
  | 'wave'
  | 'sleep';
