import { Controller, Get, HttpCode, NotFoundException, Param, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../shared/auth/public.decorator';
import { InternalCaService } from './internal-ca.service';

/**
 * Public revocation endpoints for each tenant's internal CA, as named in the
 * certificates it signs (CRL Distribution Point and Authority Info Access).
 * Unauthenticated by design: browsers, load balancers and TLS libraries fetch them.
 * The id is the CA's random public id, not the tenant id.
 */
@ApiExcludeController()
@Public()
@Controller('pki')
export class PkiController {
  constructor(private readonly internalCa: InternalCaService) {}

  @Get(':id/ca.crt')
  async caCert(@Param('id') id: string, @Res() res: Response) {
    const der = await this.internalCa.caCertificateDer(id);
    if (!der) throw new NotFoundException();
    res.setHeader('Content-Type', 'application/pkix-cert');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(der);
  }

  @Get(':id/crl')
  async crl(@Param('id') id: string, @Res() res: Response) {
    const der = await this.internalCa.crl(id);
    if (!der) throw new NotFoundException();
    res.setHeader('Content-Type', 'application/pkix-crl');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(der);
  }

  @Post(':id/ocsp')
  @HttpCode(200)
  async ocspPost(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    this.send(res, await this.internalCa.ocsp(id, body));
  }

  /** RFC 6960 A.1 GET form: base64 (URL-encoded) DER request in the path. */
  @Get(':id/ocsp/:request')
  async ocspGet(@Param('id') id: string, @Param('request') request: string, @Res() res: Response) {
    let der: Buffer;
    try {
      der = Buffer.from(decodeURIComponent(request), 'base64');
    } catch {
      der = Buffer.alloc(0);
    }
    this.send(res, await this.internalCa.ocsp(id, der));
  }

  private send(res: Response, der: Buffer) {
    res.setHeader('Content-Type', 'application/ocsp-response');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.end(der);
  }
}
