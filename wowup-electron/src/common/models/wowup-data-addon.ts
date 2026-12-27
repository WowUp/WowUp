/** One addon the WowUp in-game addon lists as having an update */
export interface WowUpDataAddonVersion {
  name: string;
  currentVersion: string;
  newVersion: string;
}

/** What `wowup_data_addon` is generated from: the values its handlebars templates read */
export interface WowUpDataAddonData {
  updatesAvailable: WowUpDataAddonVersion[];
  generatedAt: string;
  interfaceVersion: string;
  wowUpAddonName: string;
  wowUpAddonVersion: string;
}
