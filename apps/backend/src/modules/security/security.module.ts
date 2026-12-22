import { Global, Module } from '@nestjs/common';
import { SecurityEventsService } from './security-events.service';
import { OwnerSecurityController, SecurityController } from './security.controller';

/** Global so auth, guards, audit logging and job processing can record security events. */
@Global()
@Module({
  controllers: [SecurityController, OwnerSecurityController],
  providers: [SecurityEventsService],
  exports: [SecurityEventsService],
})
export class SecurityModule {}
