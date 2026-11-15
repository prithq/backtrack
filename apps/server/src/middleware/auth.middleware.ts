import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, Response } from "express";

import { auth } from "../auth/index.js";
import { ApiError } from "../errors.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthContext {
  user: AuthenticatedUser;
  sessionId: string;
  activeOrganizationId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authContext?: AuthContext;
    }
  }
}

/**
 * Resolves the Better Auth session from the incoming cookies/headers.
 * Returns null when there is no valid session.
 */
export const resolveSession = async (
  request: Request
): Promise<AuthContext | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers)
  });

  if (!session) {
    return null;
  }

  return {
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name
    },
    sessionId: session.session.id,
    activeOrganizationId: session.session.activeOrganizationId ?? null
  };
};

/**
 * Express middleware that requires a valid session. Attaches `authContext`
 * for downstream handlers.
 */
export const requireAuth = async (
  request: Request,
  _response: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const context = await resolveSession(request);

    if (!context) {
      next(new ApiError(401, "UNAUTHORIZED", "Authentication required"));
      return;
    }

    request.authContext = context;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Narrows the request to one that has passed `requireAuth`. Throws rather than
 * asserting, so a misplaced handler fails loudly instead of reading undefined.
 */
export const getAuthContext = (request: Request): AuthContext => {
  if (!request.authContext) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required");
  }

  return request.authContext;
};
