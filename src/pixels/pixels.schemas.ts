import { z } from 'zod';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from '../canvas/canvas.constants.js';

export const placePixelSchema = z.object({
  x: z
    .number()
    .int()
    .min(0)
    .max(CANVAS_WIDTH - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(CANVAS_HEIGHT - 1),
  color: z
    .number()
    .int()
    .min(0)
    .max(PALETTE.length - 1),
});

export type PlacePixelDto = z.infer<typeof placePixelSchema>;
