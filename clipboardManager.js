import GLib from 'gi://GLib';
import St from 'gi://St';

const POLL_INTERVAL_MS = 750;
const IMAGE_MIMETYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/tiff'];
const IMAGE_EXTENSIONS = new Map([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
    ['image/bmp', 'bmp'],
    ['image/tiff', 'tiff'],
]);

export class ClipboardManager {
    constructor(settings) {
        this.history = [];
        this._settings = settings;
        this._clipboard = St.Clipboard.get_default();
        this._timeoutId = 0;
        this._lastSeenId = null;
        this._destroyed = false;
        this._changedCallbacks = new Set();
        this._settingsChangedIds = [];
        this._cacheDir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'cliptoplasm']);
        GLib.mkdir_with_parents(this._cacheDir, 0o700);

        this._settingsChangedIds.push(this._settings.connect('changed::history-limit', () => {
            this._trimHistory();
            this._emitChanged();
        }));
    }

    start() {
        if (this._timeoutId)
            return;

        this._poll();
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL_INTERVAL_MS, () => {
            this._poll();
            return GLib.SOURCE_CONTINUE;
        });
    }

    destroy() {
        this._destroyed = true;

        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }

        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = [];
    }

    clear() {
        const removedEntries = this.history.filter(entry => !entry.pinned);
        for (const entry of removedEntries)
            this._deleteEntryFile(entry);

        this.history = this.history.filter(entry => entry.pinned);
        this._lastSeenId = null;
        this._emitChanged();
    }

    removeAt(index) {
        if (index < 0 || index >= this.history.length)
            return;

        this._deleteEntryFile(this.history[index]);
        this.history = [
            ...this.history.slice(0, index),
            ...this.history.slice(index + 1),
        ];
        this._emitChanged();
    }

    togglePinnedAt(index) {
        if (index < 0 || index >= this.history.length)
            return;

        this.history[index] = {
            ...this.history[index],
            pinned: !this.history[index].pinned,
        };
        this._emitChanged();
    }

    onChanged(callback) {
        this._changedCallbacks.add(callback);
        return () => this._changedCallbacks.delete(callback);
    }

    _poll() {
        this._pollImage();
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, text) => {
            if (this._destroyed)
                return;

            this._recordText(text);
        });
    }

    _recordText(text) {
        if (typeof text !== 'string')
            return;

        const id = `text:${text}`;
        if (!text.trim() || id === this._lastSeenId)
            return;

        this._lastSeenId = id;

        const entry = {
            type: 'text',
            id,
            text,
            preview: text,
        };

        this._recordEntry(entry);
    }

    _pollImage() {
        if (!this._settings.get_boolean('track-images'))
            return;

        let mimetypes = [];

        try {
            mimetypes = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) ?? [];
        } catch (error) {
            return;
        }

        const mimeType = IMAGE_MIMETYPES.find(type => mimetypes.includes(type));
        if (!mimeType)
            return;

        this._clipboard.get_content(St.ClipboardType.CLIPBOARD, mimeType, (_clipboard, bytes) => {
            if (this._destroyed || !bytes)
                return;

            this._recordImage(mimeType, bytes);
        });
    }

    _recordImage(mimeType, bytes) {
        const size = bytes.get_size?.() ?? 0;
        if (size <= 0)
            return;

        const checksum = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        const id = `image:${mimeType}:${checksum}`;

        if (id === this._lastSeenId)
            return;

        this._lastSeenId = id;

        const extension = IMAGE_EXTENSIONS.get(mimeType) ?? 'img';
        const filePath = GLib.build_filenamev([this._cacheDir, `${checksum}.${extension}`]);

        try {
            GLib.file_set_contents(filePath, bytes.get_data());
        } catch (error) {
            logError(error, 'Cliptoplasm failed to cache clipboard image');
            return;
        }

        this._recordEntry({
            type: 'image',
            id,
            mimeType,
            filePath,
            preview: mimeType.replace('image/', '').toUpperCase(),
            detail: mimeType.replace('image/', '').toUpperCase(),
            canPaste: true,
        });
    }

    _recordEntry(entry) {
        const existingEntry = this.history.find(item => item.id === entry.id);
        const deduped = this.history.filter(item => item.id !== entry.id);

        this.history = [{
            ...entry,
            pinned: existingEntry?.pinned ?? false,
        }, ...deduped];
        this._trimHistory();
        this._emitChanged();
    }

    _trimHistory() {
        const historyLimit = this._settings.get_int('history-limit');
        const pinnedCount = this.history.filter(entry => entry.pinned).length;
        const unpinnedLimit = Math.max(0, historyLimit - pinnedCount);
        const nextHistory = [];
        const removedEntries = [];
        let unpinnedCount = 0;

        for (const entry of this.history) {
            if (entry.pinned) {
                nextHistory.push(entry);
                continue;
            }

            if (unpinnedCount < unpinnedLimit) {
                nextHistory.push(entry);
                unpinnedCount++;
            } else {
                removedEntries.push(entry);
            }
        }

        this.history = nextHistory;

        for (const entry of removedEntries)
            this._deleteEntryFile(entry);
    }

    _deleteEntryFile(entry) {
        if (!entry?.filePath)
            return;

        try {
            GLib.unlink(entry.filePath);
        } catch (error) {
            // The cache file may already be gone; stale cleanup should not be noisy.
        }
    }

    _emitChanged() {
        for (const callback of this._changedCallbacks)
            callback(this.history);
    }
}
