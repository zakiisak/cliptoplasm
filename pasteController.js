import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const PASTE_DELAY_MS = 55;
const IMAGE_PASTE_DELAY_MS = 250;
const IMAGE_PASTE_MAX_AGE_MS = 2500;
const WL_COPY = '/usr/bin/wl-copy';

export class PasteController {
    constructor() {
        this._clipboard = St.Clipboard.get_default();
        this._virtualKeyboard = null;
        this._warnedAboutSynthesis = false;
        this._pasteSerial = 0;
        this._pasteTimeoutId = 0;
    }

    destroy() {
        this._cancelPendingPaste();
        this._virtualKeyboard = null;
    }

    pasteText(text, previousWindow) {
        if (!text)
            return;

        this._cancelPendingPaste();
        this._clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
        this._pasteIntoPreviousWindow(previousWindow);
    }

    pasteItem(item, previousWindow) {
        if (!item)
            return;

        this._cancelPendingPaste();

        if (item.type === 'image') {
            this._pasteImage(item, previousWindow);
            return;
        } else if (item.type === 'text' && item.text) {
            this._clipboard.set_text(St.ClipboardType.CLIPBOARD, item.text);
        } else {
            return;
        }

        this._pasteIntoPreviousWindow(previousWindow);
    }

    _pasteImage(item, previousWindow) {
        if (!item.filePath || !item.mimeType) {
            Main.notify('Cliptoplasm', 'Image entry is missing cached data.');
            return;
        }

        let contents;
        try {
            [, contents] = GLib.file_get_contents(item.filePath);
        } catch (error) {
            logError(error, 'Cliptoplasm failed to read cached image');
            Main.notify('Cliptoplasm', 'Could not read cached image.');
            return;
        }

        let subprocess;
        try {
            subprocess = Gio.Subprocess.new(
                [WL_COPY, '--type', item.mimeType],
                Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_SILENCE |
                Gio.SubprocessFlags.STDERR_PIPE);
        } catch (error) {
            logError(error, 'Cliptoplasm could not start wl-copy');
            Main.notify('Cliptoplasm', 'Could not paste image because wl-copy is unavailable.');
            return;
        }

        const serial = ++this._pasteSerial;
        const startedAt = GLib.get_monotonic_time();

        subprocess.communicate_async(GLib.Bytes.new(contents), null, (_process, result) => {
            let stderr;
            try {
                [, , stderr] = subprocess.communicate_finish(result);
            } catch (error) {
                if (serial === this._pasteSerial) {
                    logError(error, 'Cliptoplasm failed to send image to wl-copy');
                    Main.notify('Cliptoplasm', 'Could not copy image for paste.');
                }
                return;
            }

            if (!subprocess.get_successful()) {
                const message = stderr?.get_size?.() > 0 ? `wl-copy wrote ${stderr.get_size()} bytes to stderr` : 'wl-copy exited unsuccessfully';
                if (serial === this._pasteSerial) {
                    logError(new Error(message), 'Cliptoplasm failed to copy image');
                    Main.notify('Cliptoplasm', 'Could not copy image for paste.');
                }
                return;
            }
        });

        this._pasteIntoPreviousWindow(previousWindow, IMAGE_PASTE_DELAY_MS, serial, startedAt);
    }

    _pasteIntoPreviousWindow(previousWindow, delay = PASTE_DELAY_MS, serial = ++this._pasteSerial, startedAt = GLib.get_monotonic_time()) {
        this._cancelPendingPaste(false);

        if (previousWindow)
            Main.activateWindow(previousWindow);

        this._pasteTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._pasteTimeoutId = 0;

            if (serial !== this._pasteSerial)
                return GLib.SOURCE_REMOVE;

            const ageMs = (GLib.get_monotonic_time() - startedAt) / 1000;
            if (ageMs > IMAGE_PASTE_MAX_AGE_MS)
                return GLib.SOURCE_REMOVE;

            if (previousWindow && global.display.focus_window !== previousWindow)
                return GLib.SOURCE_REMOVE;

            if (!this._sendCtrlV())
                this._showManualPasteHint();

            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelPendingPaste(incrementSerial = true) {
        if (incrementSerial)
            this._pasteSerial++;

        if (!this._pasteTimeoutId)
            return;

        GLib.Source.remove(this._pasteTimeoutId);
        this._pasteTimeoutId = 0;
    }

    _sendCtrlV() {
        const keyboard = this._getVirtualKeyboard();
        if (!keyboard)
            return false;

        try {
            const now = Clutter.get_current_event_time?.() ?? global.get_current_time?.() ?? 0;
            const pressed = Clutter.KeyState?.PRESSED ?? Clutter.KeyState?.PRESSED_EVENT ?? true;
            const released = Clutter.KeyState?.RELEASED ?? Clutter.KeyState?.RELEASED_EVENT ?? false;

            keyboard.notify_keyval(now, Clutter.KEY_Control_L, pressed);
            keyboard.notify_keyval(now, Clutter.KEY_v, pressed);
            keyboard.notify_keyval(now, Clutter.KEY_v, released);
            keyboard.notify_keyval(now, Clutter.KEY_Control_L, released);
            return true;
        } catch (error) {
            logError(error, 'Cliptoplasm failed to synthesize Ctrl+V');
            return false;
        }
    }

    _getVirtualKeyboard() {
        if (this._virtualKeyboard)
            return this._virtualKeyboard;

        try {
            const backend = Clutter.get_default_backend();
            const seat = backend.get_default_seat?.();

            this._virtualKeyboard = seat?.create_virtual_device?.(
                Clutter.InputDeviceType.KEYBOARD_DEVICE) ?? null;
        } catch (error) {
            if (!this._warnedAboutSynthesis) {
                this._warnedAboutSynthesis = true;
                logError(error, 'Cliptoplasm could not create a virtual keyboard');
            }
        }

        return this._virtualKeyboard;
    }

    _showManualPasteHint() {
        Main.notify('Cliptoplasm', 'Clipboard set. Press Ctrl+V to paste.');
    }
}
