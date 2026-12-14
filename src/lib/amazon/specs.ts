// The 13 Reporting v3 specs already tested and working in the n8n flow (report_specs.json), plus the id columns Desk
// needs to match rows to live campaigns, ad groups, keywords and targets (for bids and changes later). If Amazon
// refuses a request because of an id column, the worker retries with the tested columns alone.

export type AdType = 'SP' | 'SB' | 'SD';
export type Level = 'CAMPAIGN' | 'AD_GROUP' | 'TARGET' | 'SEARCH_TERM' | 'PLACEMENT';

export interface ReportSpec {
  key: string;
  adType: AdType;
  level: Level;
  adProduct: 'SPONSORED_PRODUCTS' | 'SPONSORED_BRANDS' | 'SPONSORED_DISPLAY';
  reportTypeId: string;
  groupBy: string[];
  columns: string[];   // tested
  idColumns: string[]; // added by Desk; dropped on a column error
}

const SP_M = ['impressions', 'clicks', 'cost', 'purchases14d', 'sales14d', 'unitsSoldClicks14d'];
const SBD_M = ['impressions', 'clicks', 'cost', 'purchases', 'sales', 'unitsSold'];

export const SPECS: ReportSpec[] = [
  { key: 'sp_campaigns', adType: 'SP', level: 'CAMPAIGN', adProduct: 'SPONSORED_PRODUCTS', reportTypeId: 'spCampaigns', groupBy: ['campaign'],
    columns: ['date', 'campaignName', 'campaignId', ...SP_M], idColumns: [] },
  { key: 'sb_campaigns', adType: 'SB', level: 'CAMPAIGN', adProduct: 'SPONSORED_BRANDS', reportTypeId: 'sbCampaigns', groupBy: ['campaign'],
    columns: ['date', 'campaignName', 'campaignId', ...SBD_M], idColumns: [] },
  { key: 'sd_campaigns', adType: 'SD', level: 'CAMPAIGN', adProduct: 'SPONSORED_DISPLAY', reportTypeId: 'sdCampaigns', groupBy: ['campaign'],
    columns: ['date', 'campaignName', 'campaignId', ...SBD_M], idColumns: [] },
  { key: 'sp_adgroups', adType: 'SP', level: 'AD_GROUP', adProduct: 'SPONSORED_PRODUCTS', reportTypeId: 'spCampaigns', groupBy: ['adGroup'],
    columns: ['date', 'adGroupName', 'adGroupId', ...SP_M], idColumns: ['campaignId', 'campaignName'] },
  { key: 'sb_adgroups', adType: 'SB', level: 'AD_GROUP', adProduct: 'SPONSORED_BRANDS', reportTypeId: 'sbAdGroup', groupBy: ['adGroup'],
    columns: ['date', 'campaignName', 'adGroupName', 'adGroupId', ...SBD_M], idColumns: ['campaignId'] },
  { key: 'sd_adgroups', adType: 'SD', level: 'AD_GROUP', adProduct: 'SPONSORED_DISPLAY', reportTypeId: 'sdAdGroup', groupBy: ['adGroup'],
    columns: ['date', 'campaignName', 'adGroupName', 'adGroupId', ...SBD_M], idColumns: ['campaignId'] },
  { key: 'sp_targeting', adType: 'SP', level: 'TARGET', adProduct: 'SPONSORED_PRODUCTS', reportTypeId: 'spTargeting', groupBy: ['targeting'],
    columns: ['date', 'campaignName', 'adGroupName', 'keyword', 'matchType', 'targeting', 'keywordType', ...SP_M], idColumns: ['campaignId', 'adGroupId', 'keywordId'] },
  { key: 'sb_targeting', adType: 'SB', level: 'TARGET', adProduct: 'SPONSORED_BRANDS', reportTypeId: 'sbTargeting', groupBy: ['targeting'],
    columns: ['date', 'campaignName', 'adGroupName', 'keywordText', 'matchType', 'targetingExpression', 'targetingText', 'keywordType', ...SBD_M], idColumns: ['campaignId', 'adGroupId', 'keywordId'] },
  { key: 'sd_targeting', adType: 'SD', level: 'TARGET', adProduct: 'SPONSORED_DISPLAY', reportTypeId: 'sdTargeting', groupBy: ['targeting'],
    columns: ['date', 'campaignName', 'adGroupName', 'targetingExpression', 'targetingText', ...SBD_M], idColumns: ['campaignId', 'adGroupId', 'targetingId'] },
  { key: 'sp_searchterms', adType: 'SP', level: 'SEARCH_TERM', adProduct: 'SPONSORED_PRODUCTS', reportTypeId: 'spSearchTerm', groupBy: ['searchTerm'],
    columns: ['date', 'campaignName', 'adGroupName', 'searchTerm', 'keyword', 'matchType', 'targeting', ...SP_M], idColumns: ['campaignId', 'adGroupId', 'keywordId'] },
  { key: 'sb_searchterms', adType: 'SB', level: 'SEARCH_TERM', adProduct: 'SPONSORED_BRANDS', reportTypeId: 'sbSearchTerm', groupBy: ['searchTerm'],
    columns: ['date', 'campaignName', 'adGroupName', 'searchTerm', 'keywordText', 'matchType', ...SBD_M], idColumns: ['campaignId', 'adGroupId', 'keywordId'] },
  { key: 'sp_placements', adType: 'SP', level: 'PLACEMENT', adProduct: 'SPONSORED_PRODUCTS', reportTypeId: 'spCampaigns', groupBy: ['campaignPlacement'],
    columns: ['date', 'campaignName', 'placementClassification', ...SP_M], idColumns: ['campaignId'] },
  { key: 'sb_placements', adType: 'SB', level: 'PLACEMENT', adProduct: 'SPONSORED_BRANDS', reportTypeId: 'sbCampaignPlacement', groupBy: ['campaignPlacement'],
    columns: ['date', 'campaignName', 'placementClassification', ...SBD_M], idColumns: ['campaignId'] },
];

export const SPEC_BY_KEY = new Map(SPECS.map((s) => [s.key, s]));

/** How far back Amazon keeps each ad type (days), so the first-connect backfill asks for no more. */
export const RETENTION_DAYS: Record<AdType, number> = { SP: 90, SB: 60, SD: 60 };

/** Amazon allows at most 31 days in one report. */
export const MAX_WINDOW_DAYS = 31;

/** Housekeeping: days kept day by day (all but campaigns roll up to weeks after this), and how long anything is kept. */
export const DAILY_DAYS = 60;
export const KEEP_DAYS = 396; // 13 months

/** Campaign numbers are re-pulled for this many days each morning, since Amazon keeps adding late-attributed sales (14 days for SP). */
export const CAMPAIGN_REPULL_DAYS = 14;

export function requestBody(spec: ReportSpec, startDate: string, endDate: string, basic = false, name?: string) {
  const columns = basic ? spec.columns : [...spec.columns, ...spec.idColumns.filter((c) => !spec.columns.includes(c))];
  return {
    name: name ?? `Desk ${spec.key} ${startDate} to ${endDate}`,
    startDate, endDate,
    configuration: { adProduct: spec.adProduct, groupBy: spec.groupBy, columns, reportTypeId: spec.reportTypeId, timeUnit: 'DAILY', format: 'GZIP_JSON' },
  };
}
