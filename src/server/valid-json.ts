import { zValidator } from "@hono/zod-validator";
import type * as z from "zod";

export const INVALID = { error: "入力した内容を確かめてください" };

export const validJson = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (result, c) => {
    if (!result.success) return c.json(INVALID, 400);
  });
