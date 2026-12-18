import { z } from 'zod';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from '../canvas/canvas.constants.js';

export const createCompetitionSchema = z.object({
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().max(300).optional(),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  endsAt: z.iso.datetime({ offset: true }),
  color: z.number().int().min(0).max(PALETTE.length - 1).optional(),
  region: z
    .object({
      x: z.number().int().min(0).max(CANVAS_WIDTH - 1),
      y: z.number().int().min(0).max(CANVAS_HEIGHT - 1),
      width: z.number().int().min(1).max(CANVAS_WIDTH),
      height: z.number().int().min(1).max(CANVAS_HEIGHT),
    })
    .optional(),
});

export type CreateCompetitionDto = z.infer<typeof createCompetitionSchema>;
