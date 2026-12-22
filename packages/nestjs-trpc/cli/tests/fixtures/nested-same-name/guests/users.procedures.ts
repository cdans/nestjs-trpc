import { Query } from 'nestjs-trpc';

export class UsersProcedures_2 {
  @Query()
  list(): boolean {
    return true;
  }
}
