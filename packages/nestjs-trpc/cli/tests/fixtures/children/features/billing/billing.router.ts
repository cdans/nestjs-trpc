import { Router, Query, Mutation } from 'nestjs-trpc';
import { z } from 'zod';

@Router({ alias: 'billing' })
export class BillingQueriesRouter {
    @Query({ output: z.array(z.string()) })
    invoices() {
        return [];
    }
}

@Router({ alias: 'billing' })
export class BillingMutationsRouter {
    @Mutation({ input: z.object({ id: z.string() }) })
    cancel() {
        return;
    }
}
