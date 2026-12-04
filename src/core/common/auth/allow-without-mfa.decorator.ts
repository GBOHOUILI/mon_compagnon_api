import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_MFA = 'allowWithoutMfa';
/** Lets an admin who has not passed TOTP yet reach the route (session and MFA setup only). */
export const AllowWithoutMfa = () => SetMetadata(ALLOW_WITHOUT_MFA, true);
