import { describe, expect, it } from 'vitest';
import { createUserSchema, updateUserSchema } from '../../src/schemas/user.js';

describe('optional admin user fields', () => {
  it('accepts blank optional fields on create and rejects a malformed email', () => {
    const fields = { username: 'testuser', password: 'example-password', displayName: '', email: '' };
    expect(createUserSchema.parse(fields)).toMatchObject({ displayName: undefined, email: null });
    expect(createUserSchema.safeParse({ ...fields, email: 'invalid' }).success).toBe(false);
  });

  it('distinguishes clearing the email from omitting it on update', () => {
    expect(updateUserSchema.parse({ email: '', displayName: '' })).toEqual({ email: null, displayName: undefined });
    expect(updateUserSchema.parse({})).toEqual({});
  });
});
