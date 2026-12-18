import { z } from 'zod';

export const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(200).optional(),
});

export type CreateTeamDto = z.infer<typeof createTeamSchema>;
