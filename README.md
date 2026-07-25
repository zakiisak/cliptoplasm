# Cliptoplasm

Cliptoplasm is a GNOME Shell extension that brings a Windows 11-style `Super+V` clipboard history popup to GNOME on Wayland. It keeps recent text and image clipboard entries in memory, shows image previews, includes a searchable emoji picker, and can paste the selected item back into the window you were using.

<img src="screenshot.png" alt="Cliptoplasm clipboard history popup" width="220">

## Features

- `Super+V` clipboard history popup built as GNOME Shell chrome.
- Text clipboard history with duplicate filtering.
- Image clipboard history with cached previews.
- Searchable emoji picker with keyboard selection.
- Pin or remove individual clipboard entries.
- Clear unpinned history entries.
- Configurable history size.
- Optional image tracking.
- Configurable maximum emoji result count.
- Optional dark mode.
- Windows 11-inspired visual style.

## Requirements

- GNOME Shell 50.
- Wayland session.
- `wl-clipboard` for restoring image entries before paste.

Install `wl-clipboard` with your distribution package manager, for example:

```sh
sudo apt install wl-clipboard
```

```sh
sudo dnf install wl-clipboard
```

```sh
sudo pacman -S wl-clipboard
```

## Install From Source

Clone the repository:

```sh
git clone https://github.com/isak/cliptoplasm.git
cd cliptoplasm
```

Install it into your local GNOME Shell extensions directory:

```sh
mkdir -p ~/.local/share/gnome-shell/extensions/cliptoplasm@local
cp -r README.md prefs.js stylesheet.css popup.js pasteController.js clipboardManager.js emojiData.js extension.js metadata.json schemas ~/.local/share/gnome-shell/extensions/cliptoplasm@local/
glib-compile-schemas ~/.local/share/gnome-shell/extensions/cliptoplasm@local/schemas
```

Log out and back in so GNOME Shell rescans the extension directory. Then enable the extension:

```sh
gnome-extensions enable cliptoplasm@local
```

You can also enable it from the GNOME Extensions app.

## Usage

Press `Super+V` to open or close Cliptoplasm.

### Clipboard

- Click an entry to paste it.
- Use `Up` and `Down` to move through entries.
- Press `Enter` to paste the selected entry.
- Press `Delete` or `Backspace` to remove the selected entry.
- Use the pin button to keep an entry when clearing history.
- Use the remove button to delete one entry.
- Click `Clear all` or press `Ctrl+L` to clear unpinned entries.
- Press `Escape` to close the popup.

### Emoji

- Click the emoji tab to open the emoji picker.
- Type in the search field to filter emojis.
- Press `Tab` or `Shift+Tab` to move through emoji results.
- Press `Ctrl+Arrow` or `Ctrl+H/J/K/L` to move selection while keeping normal arrow-key editing in the search field.
- Press `Enter` to paste the selected emoji.

## Preferences

Open the extension preferences from GNOME Extensions to configure:

- History Count: number of entries kept in memory, from 1 to 100.
- Track Images: enable or disable image clipboard history.
- Dark Mode: use a dark theme for the popup.
- Emoji Result Count: maximum number of emoji buttons rendered in the picker, from 50 to 1000.

The default shortcut is `Super+V`.

## How Pasting Works

For text and emoji entries, Cliptoplasm sets the clipboard text, reactivates the previous window, and asks GNOME Shell to synthesize `Ctrl+V`.

For image entries, Cliptoplasm restores the cached image bytes with `wl-copy`, then reactivates the previous window and synthesizes `Ctrl+V`. If GNOME Shell or the target app blocks synthetic paste, Cliptoplasm still updates the clipboard and shows a notification so you can paste manually.

## Privacy And Storage

Clipboard history is kept in memory for the current GNOME Shell session. Image entries are cached under your user cache directory so previews and image paste can work. Cliptoplasm does not sync clipboard history or send clipboard contents anywhere.

Use the `Track Images` preference if you want to disable image caching.

## Limitations

- Clipboard history is not persisted across GNOME Shell restarts.
- Image paste depends on `wl-copy`, GNOME Shell virtual keyboard support, and the target application accepting pasted images.
- The extension currently targets GNOME Shell 50 on Wayland.
- X11 is not a supported target.

## Development

After changing JavaScript, CSS, metadata, or schemas, reinstall the files and compile schemas:

```sh
cp -r README.md prefs.js stylesheet.css popup.js pasteController.js clipboardManager.js emojiData.js extension.js metadata.json schemas ~/.local/share/gnome-shell/extensions/cliptoplasm@local/
glib-compile-schemas ~/.local/share/gnome-shell/extensions/cliptoplasm@local/schemas
```

For many JavaScript changes, logging out and back in is the most reliable way to force GNOME Shell to reload extension modules. Toggling the extension can work for smaller changes, but GNOME Shell may keep modules cached.

Useful commands:

```sh
gnome-extensions enable cliptoplasm@local
gnome-extensions disable cliptoplasm@local
gnome-extensions info cliptoplasm@local
journalctl --user -f -o cat
```

## License

No license has been specified yet. Add a license before distributing or accepting contributions.
