import { getSecret } from '../config/secrets';
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { SsoService } from './sso.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { SessionsService } from './sessions.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { UsersModule } from '../../modules/users/users.module';
import { TenantsModule } from '../../modules/tenants/tenants.module';
import { CryptoModule } from '../crypto/crypto.module';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: getSecret('JWT_SECRET'),
        signOptions: {
          expiresIn: (configService.get<string>('JWT_EXPIRES_IN') || '15m') as any,
        },
      }),
    }),
    UsersModule,
    TenantsModule,
    CryptoModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionsService, SsoService, JwtStrategy, JwtAuthGuard, RolesGuard],
  exports: [AuthService, SessionsService, SsoService, JwtAuthGuard, RolesGuard, JwtModule],
})
export class AuthModule { }

