import * as Store from "electron-store";
import * as log from "electron-log/main";
import { Addon } from "wowup-lib-core";

import { AddonSettingKey, AddonSettings } from "../../../src/common/models/addon-settings";

/** The settings the page may change, with the type each must have */
const SETTING_TYPES: Record<AddonSettingKey, "boolean" | "number"> = {
  isIgnored: "boolean",
  autoUpdateEnabled: "boolean",
  autoUpdateNotificationsEnabled: "boolean",
  channelType: "number",
};

/**
 * The addons electron-store, keyed by addon id. The one place in main that reads or writes it.
 *
 * electron-store keeps nothing in memory: every get or iteration reads and parses the whole file,
 * and every set or delete rewrites it. Anything that touches several addons reads the store once
 * and writes it once, or a sync of N addons costs N full rewrites of a file that grows with N.
 */
export class AddonRepository {
  public constructor(private readonly addonStore: Store) {}

  public getAll(): Addon[] {
    return [...this.addonStore].map(([, addon]) => addon as Addon);
  }

  public getById(addonId: string | undefined): Addon | undefined {
    if (typeof addonId !== "string") {
      return undefined;
    }
    return this.addonStore.get(addonId) as Addon | undefined;
  }

  /** The saved copy of each of these addons that is saved, in one read of the store */
  public getByIds(addonIds: Array<string | undefined>): Map<string, Addon> {
    const wanted = new Set(addonIds.filter((id): id is string => typeof id === "string"));
    const found = new Map<string, Addon>();
    if (wanted.size === 0) {
      return found;
    }

    for (const [key, addon] of this.addonStore) {
      if (wanted.has(key)) {
        found.set(key, addon as Addon);
      }
    }
    return found;
  }

  public getAllForInstallation(installationId: string): Addon[] {
    const addons: Addon[] = [];
    for (const [, addon] of this.addonStore) {
      if ((addon as Addon).installationId === installationId) {
        addons.push(addon as Addon);
      }
    }
    return addons;
  }

  public getAllForProvider(providerName: string): Addon[] {
    const addons: Addon[] = [];
    for (const [, addon] of this.addonStore) {
      if ((addon as Addon).providerName === providerName) {
        addons.push(addon as Addon);
      }
    }
    return addons;
  }

  public getByExternalId(externalId: string, providerName: string, installationId: string): Addon | undefined {
    for (const [, addon] of this.addonStore) {
      const a = addon as Addon;
      if (a.installationId === installationId && a.externalId === externalId && a.providerName === providerName) {
        return a;
      }
    }
    return undefined;
  }

  public getByExternalIds(externalIds: string[]): Addon[] {
    const addons: Addon[] = [];
    for (const [, addon] of this.addonStore) {
      const a = addon as Addon;
      if (a.externalId && externalIds.includes(a.externalId)) {
        addons.push(a);
      }
    }
    return addons;
  }

  public getAutoUpdateEnabled(): Addon[] {
    const addons: Addon[] = [];
    for (const [, addon] of this.addonStore) {
      const a = addon as Addon;
      if (a.isIgnored !== true && a.autoUpdateEnabled && !!a.installationId) {
        addons.push(a);
      }
    }
    return addons;
  }

  /**
   * Swap an installation's addons for a new set in one step, so two overlapping rescans
   * can't each delete before the other saves and leave both sets behind (#1561).
   */
  public replaceAllForInstallation(installationId: string, addons: Addon[]): void {
    if (typeof installationId !== "string" || !Array.isArray(addons)) {
      return;
    }

    const all = this.addonStore.store as Record<string, Addon>;
    for (const [key, addon] of Object.entries(all)) {
      if (addon?.installationId === installationId) {
        delete all[key];
      }
    }

    this.putAll(all, addons);
    this.addonStore.store = all;
  }

  public removeById(addonId: string | undefined): void {
    if (typeof addonId === "string") {
      this.addonStore.delete(addonId);
    }
  }

  /** Remove these addons, rewriting the store once */
  public removeByIds(addonIds: Array<string | undefined>): void {
    const all = this.addonStore.store as Record<string, Addon>;
    const saved = addonIds.filter((id): id is string => typeof id === "string" && id in all);
    if (saved.length === 0) {
      return;
    }

    for (const id of saved) {
      delete all[id];
    }
    this.addonStore.store = all;
  }

  public saveAll(addons: Addon[]): void {
    if (!Array.isArray(addons) || addons.length === 0) {
      return;
    }

    const all = this.addonStore.store as Record<string, Addon>;
    if (this.putAll(all, addons) > 0) {
      this.addonStore.store = all;
    }
  }

  /**
   * Change these settings of the saved addons and nothing else about them, in one read and one write.
   *
   * @returns the addons as saved, in the order asked for, without any that aren't saved
   */
  public updateSettings(addonIds: string[], settings: Partial<AddonSettings>): Addon[] {
    const changes = pickSettings(settings);
    const all = this.addonStore.store as Record<string, Addon>;
    const addons = [...new Set(addonIds)]
      .filter((id) => Object.prototype.hasOwnProperty.call(all, id))
      .map((id) => all[id]);
    if (addons.length === 0 || Object.keys(changes).length === 0) {
      return addons;
    }

    for (const addon of addons) {
      Object.assign(addon, changes);
    }
    this.addonStore.store = all;
    return addons;
  }

  /** Put the addons into a copy of the store's contents, keyed by id. Returns how many it put. */
  private putAll(all: Record<string, Addon>, addons: Addon[]): number {
    let count = 0;
    for (const addon of addons) {
      if (typeof addon?.id !== "string") {
        log.warn("malformed addon not saved", addon);
        continue;
      }

      all[addon.id] = addon;
      count += 1;
    }
    return count;
  }
}

/** They come from the page, so anything that isn't a setting, or has the wrong type, is left out */
function pickSettings(settings: Partial<AddonSettings>): Partial<AddonSettings> {
  return Object.fromEntries(
    Object.entries(SETTING_TYPES)
      .map(([key, type]) => [key, settings?.[key as AddonSettingKey], type] as const)
      .filter(([, value, type]) => typeof value === type)
      .map(([key, value]) => [key, value]),
  );
}
