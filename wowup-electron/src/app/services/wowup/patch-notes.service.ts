import { Injectable } from "@angular/core";

import ChangeLogJson from "../../../assets/changelog.json";
import { ChangeLog } from "../../models/wowup/change-log";

@Injectable({
  providedIn: "root",
})
export class PatchNotesService {
  public changeLogs: ChangeLog[] = [];

  public constructor() {
    this.changeLogs = [...CHANGELOGS, ...ChangeLogJson.ChangeLogs];
  }
}

const CHANGELOGS: ChangeLog[] = [
  {
    Version: "2.27.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Linux: WowUp can now add its AppImage to your applications menu, so you can search for it and pin it like any other app</li>
    </ul>
    <h4>Changes</h4>
    <ul>
    <li>macOS: WowUp no longer offers updates that need a newer version of macOS than yours, and tells you why</li>
    <li>Update All keeps going when one addon fails to update</li>
    <li>Syncing addons at startup is much faster for large installs and no longer rewrites your addon list for every addon</li>
    <li>WowUp now accepts -q as a short form of --quit</li>
    <li>Addon syncing now runs in WowUp's background process, and the automatic check no longer runs on top of a manual refresh</li>
    <li>WowUp's window no longer has direct access to your files, only the background process does</li>
    <li>Addon installs, updates and provider changes now run in WowUp's background process, so reloading the window no longer interrupts them</li>
    <li>Startup cleanup of your addon list now runs once per launch instead of each time you open My Addons</li>
    <li>Update several libraries WowUp is built with, including the one behind your addon lists, for their latest security fixes</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix addons on exFAT and other external drives on macOS showing a toc name mismatch warning and no version</li>
    <li>Fix installing an addon from a zip made on macOS picking up a hidden metadata file instead of the addon's toc</li>
    <li>Fix the missing dependency warning showing for addons that only depend on Blizzard's own addons</li>
    <li>Linux: fix starting WowUp with your computer launching the wrong AppImage</li>
    <li>Linux: fix the AppImage using the Electron icon instead of WowUp's</li>
    <li>Fix the footer still showing an addon count when no addons are installed</li>
    <li>Fix changing an addon's ignore, auto update or channel setting sometimes overwriting newer addon information from a sync</li>
    </ul>
    `,
  },
  {
    Version: "2.26.0",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Addon scanning, installing and provider lookups now run in WowUp's background process instead of its window</li>
    <li>Update Electron to 43.9.2</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix WowUp Hub addons that support both the current and the upcoming WoW patch (such as Raider.IO) being flagged as needing a newer WoW version</li>
    <li>Fix addon settings changed while an install was running being lost when the install finished</li>
    <li>Fix a failed addon download leaving a partial file behind</li>
    </ul>
    `,
  },
  {
    Version: "2.25.5",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Linux: the AppImage now carries update information, so tools like AppImageUpdate and Gear Lever can update WowUp</li>
    </ul>
    <h4>Changes</h4>
    <ul>
    <li>macOS: WowUp is now listed as a utility instead of a game, so it no longer turns on Game Mode while it runs</li>
    <li>Update translations for the newest messages in all languages</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix invisible expand/collapse icons in the WTF Explorer tree</li>
    <li>Fix the client selector dropdown being too narrow on My Addons and Get Addons; keep control bar buttons from wrapping</li>
    <li>Fix a false "Failed to get WowUp update" error message that appeared when checking for updates during a temporary network issue</li>
    <li>Fix addon installs sometimes failing with a "not a zip file" error because the download had not finished writing</li>
    <li>Fix links in CurseForge addon changelogs trying to open as a local file instead of in your browser</li>
    <li>Fix the Start Minimized option being ignored</li>
    <li>Windows: Fix WowUp not finding ARM64 World of Warcraft installs in some cases, such as when WowUp runs under emulation</li>
    </ul>
    `,
  },
  {
    Version: "2.25.4",
    html: `
    <h4>Features</h4>
    <ul>
    <li>WowUp now reads the game version installed through Battle.net and holds back addon updates that need a newer version of World of Warcraft than yours, which matters when a patch reaches your region later</li>
    <li>Updating such an addon by hand shows a warning first, where you can update anyway, skip it, or ignore the warning until your next game patch</li>
    <li>Automatic updates skip those addons and show a notification, and My Addons marks them with a warning icon</li>
    </ul>
    <h4>Changes</h4>
    <ul>
    <li>The Game Version column now shows the newest version for your game flavor instead of a long list</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix My Addons sometimes listing every addon more than once, for example after an update</li>
    <li>Fix the Hide, Hide Others and Minimize shortcuts (Cmd+H, Cmd+Alt+H, Cmd+M) doing nothing on macOS</li>
    <li>Fix the submenus of the addon right-click menu in My Addons opening near the top of the menu instead of next to the item</li>
    </ul>
    `,
  },
  {
    Version: "2.25.3",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Options > About now also shows the version of the installed WowUp shell, which can be older than the app itself after an in-app update</li>
    </ul>
    `,
  },
  {
    Version: "2.25.2",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Installing an addon now shows the progress of its required dependencies, and only says installed once they are all done</li>
    <li>My Addons and Get Addons can be opened while addons are installing</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix WowUp looking frozen while installing an addon with dependencies that weren't in the search results</li>
    </ul>
    `,
  },
  {
    Version: "2.25.1",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Patch notes no longer pop up after WowUp updates. You can still read them under Options > About</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix updating or reinstalling an addon not installing addons its newer versions require</li>
    </ul>
    `,
  },
  {
    Version: "2.25.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Most WowUp updates now download in the background as a small update and finish with a quick restart, instead of a full reinstall</li>
    </ul>
    <h4>Changes</h4>
    <ul>
    <li>When an update is ready, WowUp asks you to restart now or later. If you choose later, WowUp asks again after 6 hours and the restart can't be put off</li>
    <li>WowUp now checks that its files haven't been changed or damaged every time it starts</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix World of Warcraft installations not being found automatically on recent Windows 11 builds</li>
    </ul>
    `,
  },
  {
    Version: "2.24.1",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Add World of Warcraft: Forever support</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix WowUp freezing on startup and ignoring clicks when an ad blocker or ad-blocking DNS is in use (Wago version)</li>
    <li>Use the correct quotation marks in German and Norwegian translations</li>
    </ul>
    `,
  },
  {
    Version: "2.24.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Prep for World of Warcraft: Forever</li>
    <li>Add a "Force IPv4 (disable IPv6)" setting for networks where IPv6 connectivity is broken</li>
    </ul>
    <h4>Changes</h4>
    <ul>
    <li>Update the app background artwork to World of Warcraft: Forever</li>
    <li>Show the World of Warcraft: Forever logo on Classic Beta installations</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix GitHub addon updates failing to install when no personal access token is configured (@DarthWixon)</li>
    <li>Show a clearer error when an addon install or update fails due to a network problem, and wait longer between retries</li>
    <li>Fix ads reappearing after being disabled and overhanging the window edge</li>
    <li>Add missing translations across supported languages</li>
    </ul>
    `,
  },
  {
    Version: "2.23.1",
    html: `
    <h4>Fixes</h4>
    <ul>
    <li>Fix the Windows cert</li>
    </ul>
    `,
  },
  {
    Version: "2.23.0",
    html: `
    <h4>Fixes</h4>
    <ul>
    <li>Add support for CurseForge download authentication</li>
    <li>Various bug fixes and improvements</li>
    </ul>
    `,
  },
  {
    Version: "2.22.1",
    html: `
    <h4>Fixes</h4>
    <ul>
    <li>Update electron versions</li>
    <li>Various bug fixes</li>
    </ul>
    `,
  },
  {
    Version: "2.22.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Add Burning Crusade Anniversary support</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix an issue with the CurseForge search results</li>
    </ul>
    `,
  },
  {
    Version: "2.21.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Add Mists of Pandaria Classic support</li>
    </ul>
    `,
  },
  {
    Version: "2.20.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Add The War Within</li>
    </ul>
    `,
  },
  {
    Version: "2.12.0",
    html: `
    <h4>Features</h4>
    <ul>
    <li>Add Cataclysm</li>
    <h4>Changes</h4>
    <li>Remove minor warning for folders not containing exact interface match</li>
    </ul>
    `,
  },
  {
    Version: "2.11.1",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Update for better Linux support</li>
    </ul>
    `,
  },
  {
    Version: "2.11.0",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>German locale updates (Glow)</li>
    <li>Support new WoW Dragonflight 10.2 PTR</li>
    <li>Update to latest OW framework</li>
    <li>Update to latest UI framework</li>
    </ul>
    `,
  },
  {
    Version: "2.10.0",
    html: `
    <h4>Changes</h4>
    <ul>
    <li>Support new TukUI API</li>
    <li>New retry logic when downloading an addon update</li>
    </ul>
    <h4>Fixes</h4>
    <ul>
    <li>Fix XPTR client breaking Retail install</li>
    <li>Fix WTF explorer</li>
    <li>Fix External link handling</li>
    <li>If downloading an update fails button should no longer stay in error state forever</li>
    </ul>
    `,
  },
  {
    Version: "2.9.4",
    html: `
    <h4>New Features</h4>
    <ul>
    <li>Support new TukUI API</li>
    </ul>
    `,
  },
  {
    Version: "2.9.2",
    html: `
    <h4>New Features</h4>
    <ul>
    <li>Dynamic WoW client names (CyanoHao)</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Norwegian locale updates (espenja)</li>
    <li>German locale updates (maestrohdude)</li>
    <li>Russian locale updates (Valdemar)</li>
    <li>Improved WowInterface API usage for some addons</li>
    <li>Improved private GitHub repo support</li>
    <li>Disable the ability to shift + click columns</li>
    <li>Update a bunch of dependencies</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Searching on CurseForge should work more as expected</li>
    <li>Rendering lists should no longer fail due to malformed game version</li>
    <li>Fix an issue with missing client types when installing from CF page link</li>
    <li>Audio should now be muted just in case of an annoying ad</li>
    <li>Fix an issue with window not showing at startup on Mac</li>
    <li>Improve some error handling when installing addons</li>
    </ul>
    `,
  },
  {
    Version: "2.9.1",
    html: `
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>Added support for CurseForge API</li>
    <li>Added support handling CurseForge protocol</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Attempt to fix the weird diagonal line bug</li>
    <li>Fix issues with 10.x interface version detection/sorting</li>
    <li>Update a bunch of dependencies</li>
    </ul>
    `,
  },
  {
    Version: "2.9.0",
    html: `
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>Add new support for the Wrath of the Lich King Classic Beta client</li>
    <li>Add new logo for the Dragonflight Beta client</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Chinese locale updates (CyanoHao)</li>
    </ul>
    `,
  },
  {
    Version: "2.8.3",
    html: `
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>App bundle now much smaller (CyanoHao)</li>
    <li>GitHub personal access tokens now supported</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Allow removal of addons that had their dirs removed prior to delete (Linaori)</li>
    <li>Curse addon provider removed</li>
    <li>CurseV2 addon provider removed</li>
    <li>GitHub update check should now attempt to use release.json</li>
    <li>GitHub should now respect release channels better</li>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Polish locale updates (nydas3k)</li>
    <li>Chinese locale updates (CyanoHao)</li>
    <li>German locale updates (Glow)</li>
    <li>Hardware media keys no longer captured from media ads</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Allow removing of addons with no directories (Linaori)</li>
    <li>Fix some text wrapping issues on the addon context menu</li>
    <li>Fix an issue with some GitHub repos</li>
    <li>Fix an issue with saved window position breaking things</li>
    <li>Fix an issue showing wrath Github releases as retail</li>
    <li>Add a confirmation prompt every time Wago is enabled</li>
    </ul>
    `,
  },
  {
    Version: "2.7.1",
    html: `
    <h2 class="text-warning">Important CurseForge Changes</h2>
    <p>
    CurseForge will soon end the ability for WowUp to show or update their addons.<br>
    Read more about how to migrate your addons as best we can on our website.<br>
    <a href="https://wowup.io/guide/wowup/curseforge-migration">Read more here</a>
    </p>
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>New Application option to remember the last selected details tab or not. (EpicDenmos)</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>German locale updates (Glow)</li>
    <li>Russian locale updates (Medok, Valdemar)</li>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Chinese locale updates (CyanoHao)</li>
    <li>Polish locale updates (nydas3k)</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Get Addons search text now behaves in a more normal feeling way</li>
    <li>CurseForge V2 is now disabled by default</li>
    <li>Addon details install button now shows unavailable when addon is blocked</li>
    <li>Wago ad frame has a progressive backoff for error catching</li>
    </ul>`,
  },
  {
    Version: "2.7.0",
    html: `
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>New Polish language support (nydas3k)</li>
    <li>New support for installing from the <a appExternalLink href="https://wowup.io">WowUp website</a></li>
    <li>New CurseForge V2 addon provider</li>
    <li>New copy news link button</li>
    <li>GitHub/Zip addons should now survive a re-scan</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>German locale updates (Glow)</li>
    <li>Portuguese locale updates (TheLastDarkthorne)</li>
    <li>Russian locale updates (Medok)</li>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Chinese locale updates (CyanoHao)</li>
    <li>Wago is now a trusted domain by default (Artemis)</li>
    <li>Installing via GitHub URL is now more aggressive</li>
    <li>Addon detail/changelog text is now selectable</li>
    <li>Re-scanning addons is now faster</li>
    <li>Addons with folder name/toc mismatches will now be marked with a warning</li>
    <li>Middle clicking a website link will no longer open the link in a WowUp window</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Light theme can be read again</li>
    <li>Fixed an issue with Wago provider not working properly on Mac</li>
    <li>Fix an issue with caching Wago scan results</li>
    <li>Wago addon IDs should now work as expected when swapping providers</li>
    <li>Fix an issue with showing the wrong folder name for some TukUI addons</li>
    <li>Fix an issue with desktop notifications appearing if they were disabled</li>
    <li>Fix an issue with install direct zip URL not working</li>
    <li>Fix an issue with unmatched addons breaking the re-scan process</li>
    <li>Github install supports _classic, _vanilla, _tbc, _bc, and _bcc zip files</li>
    <li>Github install supports octet stream content type zips</li>
    <li>Spinner is now shown during scan at app startup</li>
    <li>My Addons spinner is now centered</li>
    <li>Updated a bunch of dependencies</li>
    </ul>`,
  },
  {
    Version: "2.6.2",
    html: `
    <h4>Fixes</h4>
    <ul>
    <li>Fixed an issue with Wago addons updating incorrectly</li>
    </ul>`,
  },
  {
    Version: "2.6.1",
    html: `
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Chinese locale updates (CyanoHao)</li>
    <li>Russian locale updates (Medok)</li>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Added the ability to collapse the sidebar if no ad is required</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Fixed an issue with having no clients locking up the app</li>
    </ul>
    `,
  },
  {
    Version: "2.6.0",
    html: `
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
    <li>Added the ability to automatically discover WoW installs for Lutris users (fultonm)</li>
    <li>
      <div>Added the new <a appExternalLink href="https://addons.wago.io/">Wago.io</a> addon provider</div>
      <a appExternalLink href="https://addons.wago.io/">
        <img src="https://cdn.wowup.io/images/wago-logo.svg" style="width: 100px; border-radius: 4px;" />
      </a>
    </li>
    <li>
      <div>New app layout courtesy of our friends at <a appExternalLink href="https://www.warcrafttavern.com">Warcraft Tavern</a>.</div>
      <a appExternalLink href="https://www.warcrafttavern.com">
        <img style="width: 200px;" loading="lazy" src="https://www.warcrafttavern.com/wp-content/uploads/2020/10/Warcraft-Tavern-Logo-768x246.png">
      </a>
    </li>
    <li>Added the ability to switch to Beta build release channel from the app</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
    <li>Spanish locale updates (SkollVargr)</li>
    <li>Chinese locale updates (CyanoHao)</li>
    <li>Russian locale updates (Medok)</li>
    <li>German locale updates (Glow)</li>
    <li>Updated At text on the My Addons page should now keep itself up to date</li>
    <li>Modified the GitHub install by URL feature to be more flexible for multi-toc addons</li>
    <li>App now starts up much faster</li>
    <li>Increased the timeout for the CurseForge provider</li>
    <li>Simplify Re-Scan logic</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
    <li>Fixed an issue with some addon IDs colliding between addon providers</li>
    <li>Fixed an issue with a provider being able to block update checks</li>
    <li>Fixed an issue with restoring the window from a pinned shortcut on the taskbar</li>
    <li>Try to fix the issue with duplicated addons</li>
    </ul>`,
  },
  {
    Version: "2.5.2",
    html: `
    <h4 style="margin-top: 1em;">Hotfix</h4>
    <ul>
    <li>Fix an issue with the guide url going to the wrong domain</li>
    </ul>`,
  },
  {
    Version: "2.5.1",
    html: `
    <h4 style="margin-top: 1em;">Hotfix</h4>
    <ul>
    <li>Update the Windows signing cert</li>
    <li>Fix an issue with the app locking up on startup sometimes</li>
    <li>Fix an issue with the import dialog failing to create an import string</li>
    </ul>
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
      <li>Added the ability to turn off system notifications for individual addons (tellier-dev)</li>
      <li>Added the ability to remove addons from the details dialog on Get Addons tab (tellier-dev)</li>
      <li>
        <div>Added the ability to import/export a list of addons for a WoW client. The first step in backing up your list of addons or sharing them with your friends!</div>
        <img style="width: 70%; border: 1px solid #666666; border-radius: 4px;" loading="lazy" src="assets/images/patch/import-export-preview.png">
      </li>
      <li>
        <div>Added the ability to create and restore backups, this is a work in progress.</div>
        <img style="width: 70%; border: 1px solid #666666; border-radius: 4px;" loading="lazy" src="assets/images/patch/backup-preview.png">
      </li>
      <li>Added a button to open the client folder for a WoW install</li>
      <li>Added WowUpHub category support</li>
      <li>Added WowUpHub preview support</li>
      <li>Added Mac M1 builds</li>
      <li>Added support for more multi-toc suffixes</li>
      <li>Added support for Classic Era PTR client</li>
      <li>Added some badges to indicate number of updates and which client needs them</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Fix an issue with addons being ignored by TukUI too early during a scan</li>
      <li>Fix an issue with certain addons not being able to be re-scanned</li>
      <li>Fix an issue with updating the same addon in multiple WoW clients at the same time</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
      <li>Spanish locale updates (SkollVargr)</li>
      <li>Chinese locale updates (CyanoHao)</li>
      <li>Russian locale updates (Medok)</li>
      <li>German locale updates (Glow)</li>
      <li>Tweak the tabs some more</li>
      <li>Performance improvements for My Addons page</li>
      <li>Images details tab is now Previews</li>
      <li>Use a different lightbox library for previews</li>
      <li>Expanded system proxy support</li>
    </ul>`,
  },
  {
    Version: "2.5.0",
    html: `
    <div>
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
      <li>Added the ability to turn off system notifications for individual addons (tellier-dev)</li>
      <li>Added the ability to remove addons from the details dialog on Get Addons tab (tellier-dev)</li>
      <li>
        <div>Added the ability to import/export a list of addons for a WoW client. The first step in backing up your list of addons or sharing them with your friends!</div>
        <img style="width: 70%; border: 1px solid #666666; border-radius: 4px;" loading="lazy" src="assets/images/patch/import-export-preview.png">
      </li>
      <li>
        <div>Added the ability to create and restore backups, this is a work in progress.</div>
        <img style="width: 70%; border: 1px solid #666666; border-radius: 4px;" loading="lazy" src="assets/images/patch/backup-preview.png">
      </li>
      <li>Added a button to open the client folder for a WoW install</li>
      <li>Added WowUpHub category support</li>
      <li>Added WowUpHub preview support</li>
      <li>Added Mac M1 builds</li>
      <li>Added support for more multi-toc suffixes</li>
      <li>Added support for Classic Era PTR client</li>
      <li>Added some badges to indicate number of updates and which client needs them</li>
    </ul>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Fix an issue with addons being ignored by TukUI too early during a scan</li>
      <li>Fix an issue with certain addons not being able to be re-scanned</li>
      <li>Fix an issue with updating the same addon in multiple WoW clients at the same time</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
      <li>Spanish locale updates (SkollVargr)</li>
      <li>Chinese locale updates (CyanoHao)</li>
      <li>Russian locale updates (Medok)</li>
      <li>German locale updates (Glow)</li>
      <li>Tweak the tabs some more</li>
      <li>Performance improvements for My Addons page</li>
      <li>Images details tab is now Previews</li>
      <li>Use a different lightbox library for previews</li>
      <li>Expanded system proxy support</li>
    </ul>`,
  },
  {
    Version: "2.4.7",
    html: `
    <div>
    <h4 style="margin-top: 1em;">New Features</h4>
    <ul>
      <li>Add support for automatic detection of new Classic Era PTR client</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
      <li>Russian locale updates (Medok)</li>
      <li>Spanish locale updates (SkollVargr)</li>
      <li>Chinese locale updates (CyanoHao)</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.6",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Update Electron to 13.5.1 to fix the <a appExternalLink style="" href="https://github.com/electron/electron/issues/31212">TukUI download issue</a></li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.5",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Fix an issue with Google Drive preventing files from being deleted</li>
      <li>Fix an issue with checking addon owners against the block list</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.4",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Fix an issue with single CurseForge addons failing, causing the whole batch of addons to be marked "Unknown"</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.3",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Fix an issue with auto updates failing with the same addon installed in multiple WoW clients</li>
      <li>Fix an caching issue with CurseForge featured addons</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.2",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>Updating the app badge should now properly check the setting</li>
    </ul>
    <h4 style="margin-top: 1em;">Changes</h4>
    <ul>
      <li>Reduce the cache time of featured addons responses</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.1",
    html: `
    <div>
    <h4 style="margin-top: 1em;">Fixes</h4>
    <ul>
      <li>The app badge toggle option is now visible for all operating systems</li>
      <li>When changing the Ignore state on an addon the app badge should update</li>
    </ul>
    </div>`,
  },
  {
    Version: "2.4.0",
    html: `<div>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>
        <div>Added a news section powered by</div>
        <a appExternalLink href="https://www.warcrafttavern.com">
        <img style="width: 200px;" loading="lazy" src="https://www.warcrafttavern.com/wp-content/uploads/2020/10/Warcraft-Tavern-Logo-768x246.png">
        </a>
        </li>
        <li>New Images tab in the addon details dialog</li>
        <li>You can now change the order of your WoW installations</li>
        <li>Added an optional app badge notification with the count of available updates for Mac and Linux users</li>
        <li>Get Addons tab will now include a list of recently updated addons from WowUpHub</li>
        <li>When opening an external link you can now trust the domain to avoid being prompted again</li>
      </ul>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Russian locale updates (Medok)</li>
        <li>German locale updates (Glow)</li>
        <li>Spanish locale updates (SkollVargr)</li>
        <li>Chinese locale updates (CyanoHao)</li>
        <li>Italian locale updates (Bito)</li>
        <li>Revamped UI</li>
        <li>WowUp updates will now download automatically</li>
        <li>Optimize update checks for WowUpHub and CurseForge providers, now faster</li>
        <li>When starting with 0 installs found, user should go to installations page</li>
        <li>Update Angular and Electron to latest</li>
      </ul>
      <h4 style="margin-top: 1em;">Fixes</h4>
      <ul>
        <li>Fixed an issue with table header font in addon details</li>
        <li>Fixed an issue with odd table de-select behavior</li>
        <li>Fixed an issue with the client selector overlapping the top toolbar</li>
        <li>Fixed an issue with re-scanning not showing the correct game version</li>
        <li>Fixed an issue with Update All button sometimes getting stuck enabled</li>
        <li>Fixed an issue with CurseForge categories throwing an error</li>
        <li>Fixed an issue with addons showing up with a blank version from WowUpHub in Get Addons</li>
        <li>Fixed several issues with light themes</li>
        <li>Reworked the app update flow</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.3.4",
    html: `<div>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Fix the numpad zoom in/out shortcuts</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.3.3",
    html: `<div>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Undo the CurseForge tweak, caused too many issues</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.3.2",
    html: `<div>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>Numpad keys can now be used to control zoom</li>
      </ul>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Russian locale updates (Medok)</li>
        <li>Scanning should now be more accurate</li>
        <li>Tweak some CurseForge matching</li>
        <li>Reduce the time that searches are cached</li>
        <li>Sorting by columns other than name should now fall back to case insensitive names</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.3.1",
    html: `<div>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>Installing from a GitHub URL now supports the new BigWigs metadata file</li>
        <li>Installing from a GitHub URL now supports -bcc zip files when a Burning Crusade client is selected</li>
        <li>The Get Addons tab will now also list Recently Added addons from CurseForge, just sort by the 'Released At' column</li>
      </ul>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>German locale updates (Glow)</li>
        <li>Chinese locale updates (CyanoHao)</li>
        <li>Spanish locale updates (SkollVargr)</li>
        <li>Using the WowUp Addon should no longer cause the Battle.net app to say "Updating" for all clients (Linaori)</li>
        <li>When re-scanning the "Released At" date should be more accurate</li>
        <li>Can no longer drag columns on "My Addons" and "Get Addons" off the screen</li>
        <li>Sorting by name is no longer case sensitive</li>
        <li>Sorting by name on "My Addons" and "Get Addons" is no longer case sensitive</li>
        <li>Long author names will now attempt to wrap all text</li>
        <li>WowUp addon companion data now has it's own provider name</li>
        <li>The WowUp addon companion data row should now be kept up to date without a re-scan</li>
        <li>A success toast will now be shown when an addon is successfully removed</li>
        <li>Optimize fetching of WowInterface data</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.3.0",
    html: `<div>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>Support for new multiple toc file addons from the WowUpHub</li>
      </ul>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Addons with warnings and ignored will be weighted at the bottom again</li>
        <li>Addons from the WowUpHub will now show author names from their respective toc files where applicable</li>
        <li>Addons that are no longer supported by a client sourced from the WowUpHub will now be marked with a warning, not throw an error</li>
        <li>Fix a display issue with selecting the latest game version when installing an addon (right click > re-install)</li>
        <li>Fix an issue with the interface version being displayed in the Game Version column after a re-scan</li>
        <li>Fix an issue with curse matches being ignored when they have no matching client type releases during a re-scan</li>
        <li>Fix an issue with over aggressive TukUI name matching during a re-scan</li>
        <li>Fix an issue Classic Era being incorrectly identified when adding it manually</li>
        </ul>
      </div>`,
  },
  {
    Version: "2.2.2",
    html: `<div>
      <h4 style="margin-top: 1em;">Changes</h4>
      <ul>
        <li>Fix some issues related to addons migrating from classic to TBC / Multiple toc files</li>
        <li>Improve TukUI searching</li>
      </ul>
      </div>`,
  },
  {
    Version: "2.2.1",
    html: `<div>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>
        <div style="margin-bottom: 0.25em;">WowUp companion data addon name updated (Linaori)</div>
        <img style="max-width: 90%; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="https://user-images.githubusercontent.com/1754678/117027014-923adf80-acfc-11eb-8127-c3c8c4564df5.png">
        </li>
        <li>Classic PTR client is now treated like a Burning Crusade client</li>
        <li>Addons in Warning state will now be at the top when sorting by status on My Addons tab</li>
        <li>Author names lists will now wrap on My Addons tab</li>
        <li>
        <div style="margin-bottom: 0.25em;">Added the installation name to the sync error toast</div>
        <img style="max-width: 50%; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="https://user-images.githubusercontent.com/20467484/117684549-b8d49c80-b17a-11eb-8792-d38aa1267f51.png">
        </li>
        <li>Tweaked the automatic column widths for My Addons tab</li>
        <li>When adding/removing an addon the count text should update again</li>
        <li>When performing a re-scan the latest addon info should be fetched once again</li>
        <li>Http circuit breaker will no longer trip for 404s</li>
        </li>
      </ul>
      </div>`,
  },
  {
    Version: "2.2.0",
    html: `<div>
      <h4>Locale Updates</h4>
      <ul>
        <li>Korean locale updates (Jaehyuk-Lee)</li>
        <li>German locale updates (Glow/maestrohdude)</li>
        <li>Spanish locale updates (SkollVargr)</li>
        <li>Chinese locale updates (CyanoHao)</li>
        <li>Russian locale updates (Medok)</li>
      </ul>
      <h4 style="margin-top: 1em;">New Features</h4>
      <ul>
        <li>
        <div style="margin-bottom: 0.25em;">Add category browsing support for CurseForge and TukUI (Strayge)</div>
        <img style="height: 200px; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="http://cdn.wowup.io/client/2.2.0/categories-1.png">
        </li>
        <li>Add new logging for addon updating (Linaori)</li>
        <li>
        <div style="margin-bottom: 0.25em;">Add support for CurseForge install links via app settings (Noxis)</div>
        <img style="height: 200px; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="http://cdn.wowup.io/client/2.2.0/curse-install-1.png">
        </li>
        <li>Add a button to remove an addon via the addon details dialog</li>
        <li>
        <div style="margin-bottom: 0.25em;">Add new detection for addons that have been removed by their provider</div>
        <img style="width: 400px; max-width: 100%; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="http://cdn.wowup.io/client/2.2.0/addon-warning-1.png">
        </li>
        <li>
        <div style="margin-bottom: 0.25em;">All new handling of World of Warcraft client installations</div>
        <img style="height: 200px; max-width: 100%; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="http://cdn.wowup.io/client/2.2.0/wow-installations-1.png">
        </li>
        <li>Add an advanced feature for symlinks in your addon folder via app settings</li>
        <li>
        <div style="margin-bottom: 0.25em;">Add initial support for Burning Crusade beta client</div>
        <img style="height: 200px; max-width: 100%; margin-bottom: 1em" class="mat-elevation-z8" loading="lazy" src="http://cdn.wowup.io/client/2.2.0/wow-tbc-logo.jpg">
        </li>
      </ul>
      <h4 style="margin-top: 1em;">Bug Fixes/Tweaks</h4>
      <ul>
        <li>Clicking the desktop notification will now focus the app</li>
        <li>Improve formatting for changelogs and descriptions</li>
        <li>Rework the sorting of the Get Addons tab</li>
        <li>Switch to a new grid library, improved performance for your lists</li>
        <li>System bar icon will now change per system theme setting on Mac</li>
        <li>Fix an issue with unzipped folders permissions on Mac</li>
        <li>Fix an issue with update all clients button being disabled when selected client had no updates</li>
        <li>Fix an issue with not rolling back an addon update when unzipping fails</li>
        <li>Fix an issue with rotating download links not being updated in the json store</li>
        <li>Fix an issue with Check Updates not checking all installations</li>
        <li>Fix an issue with Scanning ignoring disabled addon providers</li>
        <li>Fix a memory leak issue when checking for updates</li>
      </ul>
      </div>`,
  },
];
