import { z } from "zod";

/** Small request schemas that have no home in @chipin/contracts yet. */

export const verifyEmailSchema = z.object({ token: z.string().min(10).max(400) });

export const setPlanSchema = z.object({ plan: z.enum(["pro", "free"]) });

export const joinGroupSchema = z.object({ token: z.string().min(4).max(400) });

export const idParamSchema = z.string().uuid();
