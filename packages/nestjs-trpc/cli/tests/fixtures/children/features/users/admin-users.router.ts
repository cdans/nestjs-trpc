import { Router, Query } from 'nestjs-trpc';
import { z } from 'zod';

@Router({ alias: 'roles' })
export class AdminUserRolesRouter {
    @Query({ output: z.array(z.string()) })
    list() {
        return [];
    }
}

@Router({ alias: 'users', children: [AdminUserRolesRouter] })
export class AdminUsersRouter {
    @Query({ output: z.array(z.string()) })
    list() {
        return [];
    }
}
