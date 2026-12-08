import { Router } from 'nestjs-trpc';
import { AdminUsersRouter } from './admin/admin-users.router';

@Router({ alias: 'admin', children: [AdminUsersRouter] })
export class AdminRouter {}
