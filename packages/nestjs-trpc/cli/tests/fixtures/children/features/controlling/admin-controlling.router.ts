import { Router, Query } from 'nestjs-trpc';
import { z } from 'zod';

@Router({ alias: 'controlling' })
export class AdminControllingRouter {
    @Query({ output: z.string() })
    audit() {
        return 'audit';
    }
}
