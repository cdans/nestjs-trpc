import { Router } from 'nestjs-trpc';
import { UsersProcedures_2 } from './guests/users.procedures';

@Router({ alias: 'guest', nested: { users: UsersProcedures_2 } })
export class GuestRouter {}
