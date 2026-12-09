import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateEabKeyDto {
  @ApiProperty({ example: 'prod-cluster cert-manager' }) @IsString() @IsNotEmpty() @MaxLength(128) name!: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i) productId?: string;
  @ApiPropertyOptional({ description: "'INTERNAL' or a CA integration id" }) @IsOptional() @IsString() @MaxLength(64) issuer?: string;
  @ApiPropertyOptional({ example: ['*.apps.example.com'] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) allowedNames?: string[];
  @ApiPropertyOptional({ example: 90 }) @IsOptional() @IsInt() @Min(1) @Max(397) maxValidityDays?: number;
}
