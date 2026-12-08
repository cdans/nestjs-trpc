import { Router } from 'nestjs-trpc';
import { AdminUsersRouter } from '../features/users/admin-users.router';
import { AdminControllingRouter } from '../features/controlling/admin-controlling.router';
import { BillingQueriesRouter, BillingMutationsRouter } from '../features/billing/billing.router';

@Router({
    alias: 'admin',
    children: [AdminUsersRouter, AdminControllingRouter, BillingQueriesRouter, BillingMutationsRouter],
})
export class AdminRouter {}
