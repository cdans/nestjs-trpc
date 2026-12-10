import { Injectable } from '@nestjs/common';
import { MiddlewareOptions, TRPCMiddleware } from 'nestjs-trpc';

@Injectable()
export class AccountsMiddleware implements TRPCMiddleware {
  use(opts: MiddlewareOptions<{ ben?: number }>) {
    const middlewares =
      opts.ctx.ben === 1 ? ['admin', 'accounts'] : ['accounts'];
    return opts.next({ ctx: { middlewares } });
  }
}
