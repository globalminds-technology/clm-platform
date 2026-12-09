import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { GatewaysService } from './gateways.service';

/**
 * Authenticates satellite gateway ingress calls (heartbeat, command-ack).
 *
 * The gateway must send:
 *   X-Gateway-Id:  <gateway UUID>
 *   Authorization: Bearer <gateway secret issued at enrollment>
 *
 * Knowing a gateway ID alone is no longer enough to pull its commands.
 * If the request body also carries a gatewayId, it must match the header.
 */
@Injectable()
export class GatewayCredentialGuard implements CanActivate {
  constructor(private readonly gatewaysService: GatewaysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();

    const headerId = String(req.headers['x-gateway-id'] || '').trim();
    const auth = String(req.headers['authorization'] || '');
    const secret = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

    if (!headerId || !secret) {
      throw new UnauthorizedException('Gateway credentials required (X-Gateway-Id and Bearer secret)');
    }

    const bodyId = req.body?.gatewayId;
    if (bodyId && bodyId !== headerId) {
      throw new UnauthorizedException('Gateway ID in body does not match authenticated gateway');
    }

    const gateway = await this.gatewaysService.authenticateGateway(headerId, secret);
    req.gateway = gateway;
    return true;
  }
}
