import { createAuthClient } from "better-auth/react";

/** 同じドメインの /api/auth につなぐ。 */
export const authClient = createAuthClient();
