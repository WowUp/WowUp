import { Addon } from "wowup-lib-core";

export type AddonSettingKey = "isIgnored" | "autoUpdateEnabled" | "autoUpdateNotificationsEnabled" | "channelType";

/** What the user chooses about an addon. Main changes only these fields of the saved addon. */
export type AddonSettings = Pick<Addon, AddonSettingKey>;

/** Change some settings of several saved addons, leaving out the settings to keep */
export interface UpdateAddonSettingsRequest {
  addonIds: string[];
  settings: Partial<AddonSettings>;
}
