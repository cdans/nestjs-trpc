import { Router, UseMiddlewares } from 'nestjs-trpc';
import { AdminUsersRouter } from './admin/admin-users.router';
import { ProtectedMiddleware } from './protected.middleware';

@Router({ alias: 'admin', children: [AdminUsersRouter] })
@UseMiddlewares(ProtectedMiddleware)
export class AdminRouter {}
