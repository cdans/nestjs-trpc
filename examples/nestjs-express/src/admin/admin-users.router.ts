import { Inject } from '@nestjs/common';
import { Router, Query, UseMiddlewares, Ctx } from 'nestjs-trpc';
import { z } from 'zod';
import { UserService } from '../user.service';
import { ProtectedMiddleware } from '../protected.middleware';
import { userSchema } from '../user.schema';

@Router({ alias: 'users' })
export class AdminUsersRouter {
  constructor(@Inject(UserService) private readonly userService: UserService) {}

  @Query({ output: z.object({ users: z.array(userSchema), ben: z.number() }) })
  @UseMiddlewares(ProtectedMiddleware)
  async list(@Ctx() ctx: { ben: number }) {
    const user = await this.userService.getUser('1');
    return { users: [user], ben: ctx.ben };
  }
}
