import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {config} from './config.js';

export const db = createClient(config.url, config.key);
export async function isAdmin(user) {
  const {data, error} = await db.from('school_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
