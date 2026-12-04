import { AdminPermission, Role } from '../../generated/prisma/client.js';
import type { AdminGrantsRepository } from './admin-grants.repository.js';
import { AdminGrantsService } from './admin-grants.service.js';

function fakeRepository() {
  let rows: {
    userId: string;
    permission: AdminPermission;
    grantedBy: string;
  }[] = [];
  const repo = {
    list: async (userId: string) =>
      rows.filter((r) => r.userId === userId).map((r) => r.permission),
    exists: async (userId: string, permission: AdminPermission) =>
      rows.some((r) => r.userId === userId && r.permission === permission),
    replace: async (userId: string, perms: AdminPermission[], by: string) => {
      rows = rows
        .filter((r) => r.userId !== userId)
        .concat(
          perms.map((permission) => ({ userId, permission, grantedBy: by })),
        );
    },
  };
  return repo as unknown as AdminGrantsRepository;
}

describe('AdminGrantsService', () => {
  const make = () => new AdminGrantsService(fakeRepository());

  it('super admin has every permission without any grant', async () => {
    const grants = make();
    for (const perm of Object.values(AdminPermission))
      expect(await grants.has('s1', Role.SUPER_ADMIN, perm)).toBe(true);
  });

  it('an admin needs the grant', async () => {
    const grants = make();
    expect(await grants.has('a1', Role.ADMIN, AdminPermission.FINANCE)).toBe(
      false,
    );
    await grants.replace('a1', [AdminPermission.FINANCE], 's1');
    expect(await grants.has('a1', Role.ADMIN, AdminPermission.FINANCE)).toBe(
      true,
    );
    expect(await grants.has('a1', Role.ADMIN, AdminPermission.ADS)).toBe(false);
  });

  it('replace removes what is no longer listed', async () => {
    const grants = make();
    await grants.replace(
      'a1',
      [AdminPermission.FINANCE, AdminPermission.OPS],
      's1',
    );
    await grants.replace('a1', [AdminPermission.OPS], 's1');
    expect(await grants.list('a1')).toEqual([AdminPermission.OPS]);
  });

  it('non-admin roles never pass, even with a stray grant', async () => {
    const grants = make();
    await grants.replace('f1', [AdminPermission.SUPPORT], 's1');
    expect(await grants.has('f1', Role.FAMILY, AdminPermission.SUPPORT)).toBe(
      false,
    );
  });
});
