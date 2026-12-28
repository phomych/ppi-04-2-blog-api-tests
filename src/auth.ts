import type { RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from './validation.js';

export interface AuthUser {
  id: string;
  role: 'user' | 'admin';
}

function unauthorized(): HttpError {
  return new HttpError(401, 'Потрібен дійсний токен');
}

function readUser(header: string, secret: string): AuthUser {
  const token = /^Bearer +(\S+)$/i.exec(header)?.[1];
  if (!token) throw unauthorized();

  let payload: unknown;
  try {
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    throw unauthorized();
  }
  if (typeof payload !== 'object' || payload === null) throw unauthorized();

  const { sub, role } = payload as Record<string, unknown>;
  if (typeof sub !== 'string' || sub === '') throw unauthorized();
  if (role !== 'user' && role !== 'admin') throw unauthorized();
  return { id: sub, role };
}

export function createAuth(secret: string): {
  optional: RequestHandler;
  required: RequestHandler;
} {
  return {
    optional: (req, res, next) => {
      const header = req.headers.authorization;
      res.locals.user = header === undefined ? null : readUser(header, secret);
      next();
    },
    required: (req, res, next) => {
      const header = req.headers.authorization;
      if (header === undefined) throw unauthorized();
      res.locals.user = readUser(header, secret);
      next();
    },
  };
}

export function currentUser(res: Response): AuthUser | null {
  return (res.locals.user as AuthUser | null | undefined) ?? null;
}

export function requireUser(res: Response): AuthUser {
  const user = currentUser(res);
  if (!user) throw unauthorized();
  return user;
}
