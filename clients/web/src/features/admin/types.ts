import type { Capability, Reach } from '../../api/types';

// Mirrors RoleContracts, MasterContracts and ImportContracts.
export interface GrantDto { capability: Capability; reach: Reach }
export interface RoleDto {
  id: number; name: string; description: string | null; rank: number; isSystem: boolean; isStudent: boolean;
  allowedScopeLevels: string; // flags, e.g. "Department, Year"
  grants: GrantDto[];
}
export interface SettingsDto { allowQuestionEditAfterAttempts: boolean; allowAttemptReset: boolean; allowAttemptReopen: boolean; allowTimeExtension: boolean }

export type ImportField = 'username' | 'fullName' | 'email' | 'password' | 'pin' | 'role' | 'department' | 'year' | 'batch';
export type ImportCells = Record<ImportField, string>;
export interface ImportResult { created: number; errors: { row: number; message: string }[] }
