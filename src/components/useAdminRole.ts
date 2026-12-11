import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isAdminRole, type AdminRole } from '../lib/admin-roles';

export interface AdminRoleState {
  loading: boolean;
  role: AdminRole | null;
  email: string | null;
}

/**
 * The signed-in user's CRM level, read from admin_users under RLS (a user may read only their own
 * row). For hiding controls only: the database and the endpoints enforce the real rules.
 */
export function useAdminRole(): AdminRoleState {
  const [state, setState] = useState<AdminRoleState>({ loading: true, role: null, email: null });
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        if (alive) setState({ loading: false, role: null, email: null });
        return;
      }
      const { data } = await supabase.from('admin_users').select('role').eq('user_id', session.user.id).maybeSingle();
      if (alive) setState({ loading: false, role: isAdminRole(data?.role) ? data!.role : null, email: session.user.email ?? null });
    })();
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
