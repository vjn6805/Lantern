import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuthContext } from "./access.ts";

/** Return the authenticated context or send 401/403 and return null. */
export function requireAuth(
  req: FastifyRequest,
  reply: FastifyReply,
  roles?: Array<"admin" | "instructor" | "student">,
): AuthContext | null {
  const user = req.auth;
  if (!user) {
    reply.code(401).send({ error: "unauthorized", message: "Sign in or provide a valid API key." });
    return null;
  }
  if (roles && !roles.includes(user.role)) {
    reply.code(403).send({ error: "forbidden", message: "Your role cannot perform this action." });
    return null;
  }
  return user;
}

export function notFound(reply: FastifyReply, message = "Resource not found."): void {
  reply.code(404).send({ error: "not_found", message });
}

export function badRequest(reply: FastifyReply, error: string, message: string): void {
  reply.code(400).send({ error, message });
}
