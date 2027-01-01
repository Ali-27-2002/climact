import { climateColumns, type ClimateRecord, type Indicator, readRecords } from './climate-rules';
import { requireUser } from './supabase';

const pageSize = 1000; // what the Data API gives at most

/** Current values at the present outline of a site, oldest first. The database hides sites this person may not see. */
export async function loadClimate(locale: string, project: string, site: string, after: string): Promise<ClimateRecord[]> {
  const { supabase } = await requireUser(locale);
  const found: ClimateRecord[] = [];
  for (let last = 0; ; ) {
    const { data, error } = await supabase
      .from('climate_values')
      .select(climateColumns)
      .eq('project_id', project)
      .eq('site_id', site)
      .gt('period_start', after)
      .gt('id', last)
      .order('id')
      .limit(pageSize);
    if (error) throw new Error(`climate values could not be read: ${error.code}`);
    const page = readRecords(data);
    found.push(...page);
    if (page.length < pageSize) break;
    last = page.at(-1)!.id;
  }
  const order: Indicator[] = ['rainfall', 'rainfall_normal', 'rainfall_percent', 'temperature_mean', 'temperature_max', 'temperature_min'];
  return found.sort((a, b) => a.period_start.localeCompare(b.period_start) || order.indexOf(a.indicator_id) - order.indexOf(b.indicator_id));
}
