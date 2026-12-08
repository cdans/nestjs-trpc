import { Router, Query } from 'nestjs-trpc';
import { z } from 'zod';

@Router({ alias: 'controlling' })
export class ControllingRouter {
    @Query({ output: z.string() })
    report() {
        return 'report';
    }
}
