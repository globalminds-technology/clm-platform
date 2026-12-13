import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { assertProductionSafe, corsOrigins, trustProxySetting } from './shared/config/http';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  assertProductionSafe();
  const app = await NestFactory.create(AppModule);

  // Security Middleware
  app.use(helmet());
  app.use(cookieParser());
  // Behind a load balancer, trust only the configured proxy hops so client IPs
  // (rate limits, security events) cannot be spoofed with X-Forwarded-For.
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxySetting(process.env.TRUST_PROXY));

  // Only the listed portal origins may call the API with credentials.
  app.enableCors({ origin: corsOrigins(), credentials: true });

  // ACME clients post JWS bodies as application/jose+json (RFC 8555 6.2).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  // Wrapped so the layer is not named "jsonParser": Nest skips its own global JSON parser when it sees one.
  const joseParser = require('express').json({ type: ['application/jose+json'], limit: '256kb' });
  app.use('/api/v1/acme', function acmeJoseBody(req: any, res: any, next: any) {
    return joseParser(req, res, next);
  });
  // AWS SNS posts JSON with Content-Type text/plain; keep the raw text for signature checks.
  const snsParser = require('express').text({ type: '*/*', limit: '256kb' });
  app.use('/api/v1/marketplace/aws/sns', function snsTextBody(req: any, res: any, next: any) {
    return snsParser(req, res, next);
  });

  // OCSP requests are binary DER (RFC 6960).
  const ocspParser = require('express').raw({ type: ['application/ocsp-request'], limit: '16kb' });
  app.use('/api/v1/pki', function ocspRawBody(req: any, res: any, next: any) {
    return ocspParser(req, res, next);
  });

  // Global Route Prefix
  app.setGlobalPrefix('api/v1');

  // Input Validation Pipe (Enforcing strict DTO rules per .coderabbit.yaml)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // OpenAPI / Swagger Documentation
  const swaggerConfig = new DocumentBuilder()
    .setTitle('CLM Platform Control Plane API')
    .setDescription('Enterprise Certificate Lifecycle Management SaaS API & Satellite Gateway Ingress')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 4000;
  await app.listen(port, '0.0.0.0');
  logger.log(`Control plane running at http://localhost:${port}/api/v1`);
  logger.log(`Swagger OpenAPI documentation at http://localhost:${port}/api/docs`);
}

bootstrap();
