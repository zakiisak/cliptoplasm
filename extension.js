import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClipboardManager} from './clipboardManager.js';
import {PasteController} from './pasteController.js';
import {ClipboardPopup} from './popup.js';

const KEYBINDING_NAME = 'toggle-history';
const KEYBINDING_MODES = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;

export default class CliptoplasmExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._previousWindow = null;
        this._popup = null;
        this._historyChangedDisconnect = null;
        this._darkModeChangedId = 0;

        this._clipboardManager = new ClipboardManager(this._settings);
        this._clipboardManager.start();
        this._historyChangedDisconnect = this._clipboardManager.onChanged(history => {
            this._popup?.setHistory(history);
        });
        this._darkModeChangedId = this._settings.connect('changed::dark-mode', () => {
            this._popup?.setDarkMode(this._settings.get_boolean('dark-mode'));
        });

        this._pasteController = new PasteController();

        Main.wm.addKeybinding(
            KEYBINDING_NAME,
            this._settings,
            Meta.KeyBindingFlags.NONE,
            KEYBINDING_MODES,
            () => this._togglePopup());
    }

    disable() {
        Main.wm.removeKeybinding(KEYBINDING_NAME);

        this._closePopup();

        this._historyChangedDisconnect?.();
        this._historyChangedDisconnect = null;

        if (this._darkModeChangedId) {
            this._settings.disconnect(this._darkModeChangedId);
            this._darkModeChangedId = 0;
        }

        this._clipboardManager?.destroy();
        this._clipboardManager = null;

        this._pasteController?.destroy();
        this._pasteController = null;
        this._settings = null;
        this._previousWindow = null;
    }

    _togglePopup() {
        if (this._popup?.isOpen) {
            this._closePopup();
            return;
        }

        this._previousWindow = global.display.focus_window;
        this._openPopup();
    }

    _openPopup() {
        const popup = new ClipboardPopup({
            history: this._clipboardManager.history,
            emojiMaxResults: this._settings.get_int('emoji-max-results'),
            darkMode: this._settings.get_boolean('dark-mode'),
            previousWindow: this._previousWindow,
            onClose: () => this._closePopup(),
            onPaste: item => this._pasteItem(item),
            onDelete: index => {
                this._clipboardManager.removeAt(index);
                this._popup?.setHistory(this._clipboardManager.history);
            },
            onPin: index => {
                this._clipboardManager.togglePinnedAt(index);
                this._popup?.setHistory(this._clipboardManager.history);
            },
            onClear: () => {
                this._clipboardManager.clear();
                this._popup?.setHistory(this._clipboardManager.history);
            },
        });

        try {
            popup.open();
            this._popup = popup;
        } catch (error) {
            popup.destroy();
            logError(error, 'Cliptoplasm failed to open popup');
        }
    }

    _closePopup() {
        if (!this._popup)
            return;

        const popup = this._popup;
        this._popup = null;
        popup.destroy();
    }

    _pasteItem(item) {
        const previousWindow = this._previousWindow;
        this._closePopup();
        this._pasteController.pasteItem(item, previousWindow);
    }
}
