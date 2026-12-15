export type Role = 'admin' | 'manager' | 'employee'

const rank: Record<Role, number> = { employee: 1, manager: 2, admin: 3 }

/** true if `role` is at least `min` (admin > manager > employee). */
export function hasAtLeast(role: Role | null | undefined, min: Role): boolean {
  return !!role && rank[role] >= rank[min]
}
