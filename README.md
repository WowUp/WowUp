<p align="center">
  <img src="https://cdn.wowup.io/site/assets/icons/android-chrome-512x512.png" width="200" />
</p>

# WowUp Client Repository

[![WowUp on Discord](https://img.shields.io/static/v1?label=Discord&message=WowUp&color=7289DA)](https://discord.gg/rk4F5aD)
[![WowUp on Patreon](https://img.shields.io/static/v1?label=Patreon&message=WowUp&color=f96854)](https://www.patreon.com/jliddev)

This is the repository for our [WowUp](https://wowup.io) client with [CurseForge](https://curseforge.com) support for Windows, Mac, and Linux.

## WowUp

![image](https://user-images.githubusercontent.com/20467484/150164985-673d02da-e7ec-42aa-b77d-655c8e3117ff.png)

WowUp is the community centered World of Warcraft addon updater. We attempt to bring the addon community together in an easy to use updater application. We have an ever growing list of supported features.

- Support for all major addon sources
- Discover or find new addons across addon sources
- Handle all your different World of Warcraft clients
- Auto updates
- [Companion addon](https://github.com/WowUp/WowUp.Addon)

## Installing

### Latest Releases

The latest WowUp release is always available on our website [wowup.io](https://wowup.io)

### Beta Releases

If you feel like helping us test the latest and greatest changes beta builds are available on [GitHub](https://github.com/WowUp/WowUp/releases)

### Add the AppImage to your Linux application menu

Choose **Add to Applications** when WowUp asks on its first visible launch. You can then search
for **WowUp** or **WowUp-CF** or pin its icon from your desktop's application menu.

On CachyOS, open **CachyOS Package Installer**, enable **AppImage** in its settings if needed, and
drop the downloaded WowUp AppImage onto the **AppImage** page. Confirm the installation.
On other distributions, use an [AppImage desktop integration tool](https://docs.appimage.org/user-guide/run-appimages.html#integrating-appimages-into-the-desktop).

The AppImage bundles a `.desktop` file and the WowUp icon. The installer registers a launcher from
them in your user applications directory, usually `~/.local/share/applications`, with a command
that opens the installed AppImage. Search for **WowUp** or **WowUp-CF** (CurseForge) in your
application menu and select its icon to launch it.

### Community Support Alternatives

#### [WinGet](https://learn.microsoft.com/en-us/windows/package-manager/winget/)

Ships with Windows 10 and 11.  You can install WowUp With Wago using:

```cmd
winget install wowup.wowup
```

Or Wowup with CurseForge with:

```cmd
winget install wowup.cf
```

#### [Chocolatey](https://chocolatey.org)

You can also install the latest version via Chocolatey package manager:

```cmd
choco install wowup
```

## Contributing

We welcome any and all contributions from translations to feature pull requests.

Please read our [contribution guide](https://github.com/WowUp/WowUp/blob/master/CONTRIBUTING.md) to get started.

## Feedback

If you have a question, comment, or request we have several ways you can communicate them.

- Create a [bug or feature request](https://github.com/WowUp/WowUp/issues)
- Contact us on [Discord](https://discord.gg/rk4F5aD)

## Related Projects

We have a couple companion projects that are related to WowUp

- [Companion Addon](https://github.com/WowUp/WowUp.Addon)
- [App Updater](https://github.com/WowUp/WowUpUpdater) (Deprecated)

## Code of Conduct

Please read and understand our [Code of Conduct](https://github.com/WowUp/WowUp/blob/master/CODE_OF_CONDUCT.md) when submitting a bug or feature request here or on Discord.

## License

Copyright (c) WowUp LLC. All rights reserved.

Licensed under the [GNU General Public License v3.0](https://github.com/WowUp/WowUp/blob/master/LICENSE) license.
