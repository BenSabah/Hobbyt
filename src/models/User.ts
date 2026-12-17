export type UserRole = 'admin' | 'user';

export interface User {
    uid: string;
    username: string;
    passwordHash: string;
    role: UserRole;
}
