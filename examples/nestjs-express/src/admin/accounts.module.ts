import { Module } from '@nestjs/common';
import { UserService } from '../user.service';
import { AccountsMiddleware } from './accounts.middleware';
import { AccountsProcedures } from './accounts.procedures';

@Module({
  providers: [AccountsProcedures, AccountsMiddleware, UserService],
})
export class AccountsModule {}
