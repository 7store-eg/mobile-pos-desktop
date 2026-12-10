import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = "https://psmnxrbjguuwyphtornr.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBzbW54cmJqZ3V1d3lwaHRvcm5yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgxNDk2MDUsImV4cCI6MjA5MzcyNTYwNX0.2BSaKuElTNC0BS2u_n4XqaOFCSKROWcdoOIpCrP8rtk";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: typeof window !== 'undefined' ? localStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
  }
});
