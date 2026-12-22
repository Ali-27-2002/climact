import { notFound } from 'next/navigation';
import { cache } from 'react';
import { requireUser } from './supabase';

type Listed = { id: string; name: string; name_ar: string | null; slug: string };
type Organization = Listed & {
  kind: string;
  country_code: string;
  timezone: string;
  website: string | null;
  description: string | null;
  status: string;
  require_mfa: boolean;
};

/** The organizations this person belongs to; the database leaves out all others. */
export const myOrganizations = cache(async (locale: string): Promise<Listed[]> => {
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase.from('organizations').select('id,name,name_ar,slug').order('name');
  if (error) throw new Error(`organizations could not be read: ${error.code}`);
  return data;
});

/** One organization and what this person may do there. Someone else's looks like one that does not exist. */
export const loadOrganization = cache(async (locale: string, slug: string) => {
  const { supabase, factor } = await requireUser(locale);
  const { data, error } = await supabase
    .from('organizations')
    .select('id,name,name_ar,slug,kind,country_code,timezone,website,description,status,require_mfa')
    .eq('slug', slug)
    .maybeSingle<Organization>();
  if (error) throw new Error(`organization could not be read: ${error.code}`);
  if (!data) notFound();
  const permissions = await supabase.rpc('my_org_permissions', { p_org: data.id });
  if (permissions.error) throw new Error(`permissions could not be read: ${permissions.error.code}`);
  const granted = new Set(permissions.data as string[]);
  return { organization: data, can: (permission: string) => granted.has(permission), hasTwoStep: !!factor };
});
