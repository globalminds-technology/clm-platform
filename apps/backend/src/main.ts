import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { assertProductionSafe } from './shared/config/http';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  assertProductionSafe();
  const app = await NestFactory.create(AppModule);

  configureApp(app);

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
  // SIGTERM/SIGINT run the shutdown hooks: readiness turns 503, then the DB pool drains.
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');
  logger.log(`Control plane running at http://localhost:${port}/api/v1`);
  logger.log(`Swagger OpenAPI documentation at http://localhost:${port}/api/docs`);
}

bootstrap();
