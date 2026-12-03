import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/jwt';
import { UnauthorizedError } from '../utils/errors';

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  try {
    // Prefer explicit Authorization: Bearer header so a stale/expired cookie never masks a freshly refreshed JWT
    const bearerHeader = req.headers.authorization;
    let token = bearerHeader?.startsWith('Bearer ') ? bearerHeader.split(' ')[1]?.trim() : undefined;

    if (!token) {
      token = req.cookies?.curalink_access;
    }

    if (!token) {
      throw new UnauthorizedError('Authentication token is required');
    }

    const decodedPayload = verifyToken(token);

    req.user = {
      id: decodedPayload.id,
      email: decodedPayload.email,
      role: decodedPayload.role,
    };

    next();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      next(error);
    } else if (error instanceof Error) {
      next(new UnauthorizedError(error.message));
    } else {
      next(new UnauthorizedError('Invalid authentication token'));
    }
  }
}
