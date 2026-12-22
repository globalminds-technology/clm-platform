import * as crypto from 'crypto';
import { Injectable, ConflictException, ForbiddenException, NotFoundException, Logger } from '@nestjs/common';
import { UsersRepository, type UserEntityWithPassword } from './users.repository';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { MailService } from '../../shared/mail/mail.service';
import { Role, UserStatus, isOwnerRole, type User, type InviteMemberRequest } from '@clm/shared-types';
import { type CreateUserDto } from './dto/create-user.dto';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly cryptoService: CryptoService,
    private readonly mailService: MailService,
  ) { }

  /** Owner (vendor) roles can only be granted by a Super Admin; tenants never get them. */
  assertAssignable(role: Role, actorRole?: string) {
    if (!Object.values(Role).includes(role)) throw new ForbiddenException(`Unknown role ${role}`);
    if (isOwnerRole(role) && actorRole !== Role.SUPER_ADMIN) throw new ForbiddenException('Owner roles cannot be assigned to tenant users');
  }

  async invite(tenantId: string, req: InviteMemberRequest, tenantName ?: string, actorRole?: string): Promise < User & { temporaryPassword?: string } > {
      this.assertAssignable(req.role, actorRole);
      const existing = await this.usersRepository.findByEmailGlobal(req.email);
      if(existing) {
        throw new ConflictException(`The email '${req.email}' is already used by an account. Use a different email.`);
      }

    // Use admin-specified password or generate random 12-char secure temporary password
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
      const tempPassword = req.password?.trim() || Array.from({ length: 16 }, () => chars[crypto.randomInt(chars.length)]).join('');
      const passwordHash = await this.cryptoService.hashPassword(tempPassword);

      const user = await this.usersRepository.create(
        tenantId,
        {
          email: req.email,
          password: tempPassword,
          firstName: req.firstName,
          lastName: req.lastName,
          role: req.role,
        },
        passwordHash,
      );

      // Dispatch welcome email asynchronously without blocking transaction
      this.mailService
        .sendWelcomeCredentials({
          email: user.email,
          name: `${user.firstName} ${user.lastName}`.trim(),
          role: user.role,
          tempPassword,
          tenantName: tenantName || 'Your Organization',
        })
        .catch(err => {
          this.logger.error(`Error sending invitation email to ${user.email}: ${err.message}`);
        });

      this.logger.log(`Invited member ${user.id} (${user.email}) with role ${user.role}`);
      return {
        ...user,
        temporaryPassword: tempPassword,
      };
    }

  async updateRole(tenantId: string, userId: string, role: Role, actorRole?: string): Promise < User > {
      this.assertAssignable(role, actorRole);
      try {
        // An admin's choice wins over the SSO group mapping from now on.
        return await this.usersRepository.updateRole(tenantId, userId, role);
      } catch {
        throw new NotFoundException(`User with ID '${userId}' not found.`);
      }
    }

  async updateStatus(tenantId: string, userId: string, status: UserStatus): Promise < User > {
      try {
        return await this.usersRepository.updateStatus(tenantId, userId, status);
      } catch {
        throw new NotFoundException(`User with ID '${userId}' not found.`);
      }
    }

  async create(tenantId: string, dto: CreateUserDto, actorRole?: string): Promise < User > {
      this.assertAssignable(dto.role, actorRole);
      const existing = await this.usersRepository.findByEmailGlobal(dto.email);
      if(existing) {
        throw new ConflictException(`The email '${dto.email}' is already used by an account. Use a different email.`);
      }

    const passwordHash = await this.cryptoService.hashPassword(dto.password);
      const user = await this.usersRepository.create(tenantId, dto, passwordHash);
      this.logger.log(`Created user ${user.id} (${user.email}) under tenant ${tenantId}`);
      return user;
    }

  async findAll(tenantId: string): Promise < User[] > {
      return this.usersRepository.findAll(tenantId);
    }

  async findById(tenantId: string, id: string): Promise < User > {
      const user = await this.usersRepository.findById(tenantId, id);
      if(!user) {
        throw new NotFoundException(`User with ID '${id}' not found.`);
      }
    return user;
    }

  async findByEmail(tenantId: string, email: string): Promise < UserEntityWithPassword | null > {
      return this.usersRepository.findByEmail(tenantId, email);
    }

  async findByEmailGlobal(email: string): Promise < UserEntityWithPassword | null > {
      return this.usersRepository.findByEmailGlobal(email);
    }

  async updateLastLogin(tenantId: string, id: string): Promise < void> {
      await this.usersRepository.updateLastLogin(tenantId, id);
    }

  async updatePasswordGlobal(email: string, passwordHash: string): Promise < void> {
      await this.usersRepository.updatePasswordGlobal(email, passwordHash);
    }
  }


